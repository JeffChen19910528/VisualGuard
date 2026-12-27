using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public record RunConfig(
    List<string> Routes, List<string> Browsers, List<ViewportDef> Viewports, int TimeoutMs, List<string> Rules,
    double PixelThreshold, double MaxDiffRatio, bool Explore, List<string> SkippedRoutes, string Target);

/// <summary>Decides what a new or cancelled run consists of; execution belongs to <see cref="RunExecutor"/>.</summary>
public class RunService(AppDb db, RunQueue queue)
{
    private const int MaxCases = 600;

    public async Task<TestRun> CreateAsync(Project project, string kind, List<int>? routeIds, List<string>? browsers, List<ViewportDef>? viewports,
        (string Route, int? IssueId)? verify = null)
    {
        if (!project.AuthorizationConfirmed && project.SourceType == "Url")
            throw new ValidationException("請先在專案中確認您擁有或已獲授權測試此目標");
        var isApp = project.Platform != Platforms.Web;
        if (isApp && kind == "Discovery") throw new ValidationException("應用程式不支援自動路由探索，請手動新增畫面路徑");
        if (isApp && !project.StartApproved) throw new ValidationException("請先在專案中核准執行此應用程式");
        var settings = await SettingsStore.LoadAsync(db);
        var routes = await db.Routes.Where(r => r.ProjectId == project.Id).OrderBy(r => r.Path).ToListAsync();
        if (routeIds is { Count: > 0 })
        {
            var wanted = routeIds.ToHashSet();
            routes = routes.Where(r => wanted.Contains(r.Id)).ToList();
        }
        var selected = verify is { } v ? [v.Route] : routes.Where(r => r.Enabled && !r.Dynamic).Select(r => r.Path).Take(200).ToList();
        var skipped = verify is null ? routes.Where(r => !r.Enabled || r.Dynamic).Select(r => r.Path).ToList() : [];
        if (selected.Count == 0 && kind == "Test") selected = ["/"];
        // For applications the "browser" dimension is the platform itself.
        browsers = isApp ? [project.Platform] : (browsers is { Count: > 0 } ? browsers : settings.Browsers).Distinct().ToList();
        if (!isApp && browsers.Any(b => !Vocabulary.Browsers.Contains(b))) throw new ValidationException("不支援的瀏覽器");
        viewports = viewports is { Count: > 0 } ? viewports : isApp ? AppTargetRules.DefaultViewports(project.Platform) : settings.Viewports;
        Validate(viewports);
        if ((long)selected.Count * browsers.Count * viewports.Count > MaxCases) throw new ValidationException($"單次測試最多 {MaxCases} 個案例，請減少路由、瀏覽器或解析度");

        var rules = await db.Rules.Where(r => r.Enabled).Select(r => r.Id).ToListAsync();
        var config = new RunConfig(selected, browsers, viewports, settings.TimeoutMs, rules, project.PixelThreshold, project.MaxDiffRatio,
            project.Explore, skipped, Describe(project));
        var run = new TestRun { ProjectId = project.Id, Kind = kind, ConfigJson = JsonSerializer.Serialize(config, Json.Options), VerifyIssueId = verify?.IssueId };
        db.TestRuns.Add(run);
        await db.SaveChangesAsync();
        queue.Enqueue(run.Id);
        return run;
    }

    /// <summary>Returns false when the run has already ended.</summary>
    public async Task<bool> CancelAsync(TestRun run)
    {
        if (run.Status == "Queued") { run.Status = "Cancelled"; run.FinishedAt = DateTime.UtcNow; await db.SaveChangesAsync(); }
        else if (run.Status == "Running") queue.Cancel(run.Id);
        else return false;
        return true;
    }

    public static void Validate(List<ViewportDef> viewports)
    {
        if (viewports.Count is 0 or > 12) throw new ValidationException("解析度需為 1–12 組");
        if (viewports.Any(v => v.Width is < 200 or > 3840 || v.Height is < 200 or > 2400 || v.Dpr is < 1 or > 3 || string.IsNullOrWhiteSpace(v.Name) || v.Name.Length > 40 || v.Name.Contains('|')))
            throw new ValidationException("解析度範圍：寬 200–3840、高 200–2400、縮放 1–3，名稱 1–40 字");
        if (viewports.Select(v => v.Name).Distinct().Count() != viewports.Count) throw new ValidationException("解析度名稱不可重複");
    }

    private static string Describe(Project p) =>
        p.Platform != Platforms.Web ? $"{p.Platform}: {(p.AppId.Length > 0 ? p.AppId : p.AppPath)}" :
        p.StartApproved && p.StartScript.Length > 0 ? $"npm run {p.StartScript} → {p.StartUrl}" : p.BaseUrl.Length > 0 ? p.BaseUrl : "唯讀靜態伺服器";
}
