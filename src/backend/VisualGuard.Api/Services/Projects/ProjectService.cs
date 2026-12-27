using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public record ProjectInput(
    string? Name, string? Description, string? SourceType, string? RootPath, string? ServeSubdir, string? BaseUrl,
    bool AllowLocalhost, bool AllowPrivateNetwork, bool AuthorizationConfirmed, string? StartScript, string? StartUrl, bool StartApproved,
    List<string>? ExtraOrigins, List<string>? MaskSelectors, List<string>? ScrollSelectors, string? StorageStatePath,
    bool Explore, int? MaxPages, int? MaxDepth, double? PixelThreshold, double? MaxDiffRatio,
    string? Platform = null, string? AppPath = null, string? AppId = null, string? DeviceId = null, string? AppiumUrl = null);

public record LastRun(int Id, string Status, DateTime CreatedAt);
public record ProjectOverview(Project Project, Dictionary<string, int> OpenIssues, LastRun? LastRun);

/// <summary>Project records: validation, saving, listing and removal.</summary>
public partial class ProjectService(AppDb db, Storage storage)
{
    [GeneratedRegex("^[A-Za-z0-9:_-]{1,64}$")] private static partial Regex ScriptName();

    public async Task<List<ProjectOverview>> OverviewAsync()
    {
        var projects = await db.Projects.AsNoTracking().OrderBy(p => p.Name).ToListAsync();
        var open = (await db.Issues.Where(i => Vocabulary.OpenIssueStatuses.Contains(i.Status))
                .GroupBy(i => new { i.ProjectId, i.Severity }).Select(g => new { g.Key.ProjectId, g.Key.Severity, Count = g.Count() }).ToListAsync())
            .ToLookup(x => x.ProjectId);
        var latestIds = db.TestRuns.Where(r => r.Kind == "Test").GroupBy(r => r.ProjectId).Select(g => g.Max(r => r.Id));
        var latest = await db.TestRuns.AsNoTracking().Where(r => latestIds.Contains(r.Id)).ToDictionaryAsync(r => r.ProjectId);
        return projects.Select(p => new ProjectOverview(p, open[p.Id].ToDictionary(o => o.Severity, o => o.Count),
            latest.TryGetValue(p.Id, out var r) ? new LastRun(r.Id, r.Status, r.CreatedAt) : null)).ToList();
    }

    public async Task<Project> CreateAsync(ProjectInput input)
    {
        var defaults = await SettingsStore.LoadAsync(db);
        var project = new Project { PixelThreshold = defaults.PixelThreshold, MaxDiffRatio = defaults.MaxDiffRatio };
        await ApplyAsync(project, input);
        db.Projects.Add(project);
        await db.SaveChangesAsync();
        return project;
    }

    public async Task UpdateAsync(Project project, ProjectInput input)
    {
        await ApplyAsync(project, input);
        await db.SaveChangesAsync();
    }

    public Task<bool> HasActiveRunAsync(int projectId) =>
        db.TestRuns.AnyAsync(r => r.ProjectId == projectId && Vocabulary.ActiveRunStatuses.Contains(r.Status));

    /// <summary>Removes VisualGuard's records and evidence only; the target folder is never touched.</summary>
    public async Task DeleteAsync(Project project)
    {
        var id = project.Id;
        var cases = db.TestCases.Where(c => db.TestRuns.Any(r => r.Id == c.TestRunId && r.ProjectId == id));
        var files = new HashSet<string?>();
        files.UnionWith(await cases.Select(c => c.Screenshot).ToListAsync());
        files.UnionWith(await db.VisualDiffs.Where(d => cases.Any(c => c.Id == d.TestCaseId)).Select(d => d.DiffPath).ToListAsync());
        files.UnionWith(await db.IssueOccurrences.Where(o => db.Issues.Any(i => i.Id == o.IssueId && i.ProjectId == id)).Select(o => o.Screenshot).ToListAsync());
        files.UnionWith(await db.Baselines.Where(b => b.ProjectId == id).Select(b => b.Path).ToListAsync());
        files.UnionWith(await db.Reports.Where(r => r.ProjectId == id).Select(r => r.Path).ToListAsync());
        db.Projects.Remove(project);
        await db.SaveChangesAsync();
        foreach (var file in files) storage.Delete(file);
    }

    private static List<string> Lines(List<string>? input, int max = 30) =>
        (input ?? []).Select(s => s.Trim()).Where(s => s.Length is > 0 and <= 300).Distinct().Take(max).ToList();

    private async Task ApplyAsync(Project p, ProjectInput i)
    {
        var name = (i.Name ?? "").Trim();
        if (name.Length is 0 or > 100) throw new ValidationException("專案名稱為 1–100 字");
        p.Name = name;
        p.Description = (i.Description ?? "").Trim();
        p.Platform = string.IsNullOrEmpty(i.Platform) ? Platforms.Web : i.Platform;
        if (!Platforms.All.Contains(p.Platform)) throw new ValidationException("未知的測試平台");
        p.SourceType = p.Platform != Platforms.Web ? Platforms.AppSource : i.SourceType == "Url" ? "Url" : "Folder";
        p.AllowLocalhost = i.AllowLocalhost; p.AllowPrivateNetwork = i.AllowPrivateNetwork; p.AuthorizationConfirmed = i.AuthorizationConfirmed;
        p.BaseUrl = (i.BaseUrl ?? "").Trim();
        p.RootPath = ""; p.ServeSubdir = ""; p.StartScript = ""; p.StartUrl = ""; p.StartApproved = false;
        p.AppPath = ""; p.AppId = ""; p.DeviceId = ""; p.AppiumUrl = "";
        if (p.SourceType == Platforms.AppSource) { p.BaseUrl = ""; AppTargetRules.Apply(p, i, storage.DataDir); }
        else if (p.SourceType == "Folder") await ApplyFolderAsync(p, i);
        else if (p.BaseUrl.Length == 0) throw new ValidationException("請輸入目標 URL");
        if (p.BaseUrl.Length > 0)
        {
            if (!p.AuthorizationConfirmed) throw new ValidationException("請確認您擁有或已獲授權測試此目標");
            await UrlGuard.ValidateAsync(p.BaseUrl, p.AllowLocalhost, p.AllowPrivateNetwork);
        }
        p.ExtraOrigins = Lines(i.ExtraOrigins, 10);
        foreach (var origin in p.ExtraOrigins) await UrlGuard.ValidateAsync(origin, p.AllowLocalhost, p.AllowPrivateNetwork);
        p.MaskSelectors = Lines(i.MaskSelectors); p.ScrollSelectors = Lines(i.ScrollSelectors);
        p.StorageStatePath = StorageState(i.StorageStatePath);
        p.Explore = i.Explore;
        p.MaxPages = Math.Clamp(i.MaxPages ?? 50, 1, 200);
        p.MaxDepth = Math.Clamp(i.MaxDepth ?? 3, 0, 6);
        p.PixelThreshold = Math.Clamp(i.PixelThreshold ?? p.PixelThreshold, 0, 1);
        p.MaxDiffRatio = Math.Clamp(i.MaxDiffRatio ?? p.MaxDiffRatio, 0, 1);
        p.UpdatedAt = DateTime.UtcNow;
    }

    private async Task ApplyFolderAsync(Project p, ProjectInput i)
    {
        p.RootPath = PathGuard.Directory(i.RootPath, true, storage.DataDir);
        p.ServeSubdir = (i.ServeSubdir ?? "").Trim().Trim('/', '\\');
        if (p.ServeSubdir.Length > 0) PathGuard.Combine(p.RootPath, p.ServeSubdir);
        p.StartScript = (i.StartScript ?? "").Trim();
        p.StartUrl = (i.StartUrl ?? "").Trim();
        p.StartApproved = i.StartApproved && p.StartScript.Length > 0;
        if (p.StartScript.Length > 0 && !ScriptName().IsMatch(p.StartScript))
            throw new ValidationException("啟動腳本需填 package.json 中的 script 名稱");
        if (p.StartApproved)
        {
            var url = await UrlGuard.ValidateAsync(p.StartUrl, p.AllowLocalhost, false);
            if (!url.IsLoopback) throw new ValidationException("啟動腳本的網址必須是 localhost");
        }
    }

    private static string StorageState(string? input)
    {
        var path = (input ?? "").Trim();
        if (path.Length > 0 && (!Path.IsPathFullyQualified(path) || path.StartsWith(@"\\") || !path.EndsWith(".json", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)))
            throw new ValidationException("登入狀態需為存在的本機 .json 檔案絕對路徑");
        return path;
    }
}
