using System.Text.Json;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Translates a project and a run configuration into the worker's job document.</summary>
public class JobBuilder(Storage storage, IBrowserWorker worker)
{
    public async Task<Dictionary<string, object?>> BuildAsync(TestRun run, Project project, RunConfig config, IEnumerable<Baseline> baselines, string outDir)
    {
        var job = await TargetAsync(project);
        job["platform"] = project.Platform;
        job["type"] = run.Kind == "Discovery" ? "crawl" : "test";
        job["outDir"] = outDir;
        job["routes"] = config.Routes;
        job["browsers"] = config.Browsers;
        job["viewports"] = config.Viewports;
        job["timeoutMs"] = config.TimeoutMs;
        job["rules"] = config.Rules;
        job["explore"] = config.Explore;
        job["maskSelectors"] = project.MaskSelectors;
        job["scrollSelectors"] = project.ScrollSelectors;
        job["crawl"] = new { maxPages = project.MaxPages, maxDepth = project.MaxDepth };
        job["tolerance"] = new { pixelThreshold = config.PixelThreshold, maxDiffRatio = config.MaxDiffRatio };
        job["baselines"] = baselines.Where(b => File.Exists(storage.Resolve(b.Path))).ToDictionary(
            b => $"{b.Route}|{b.Browser}|{b.Viewport}",
            b => new { path = storage.Resolve(b.Path), rects = JsonSerializer.Deserialize<JsonElement>(b.RectsJson) });
        return job;
    }

    /// <summary>Where the pages come from and which network addresses the browser may reach.</summary>
    private async Task<Dictionary<string, object?>> TargetAsync(Project project)
    {
        var job = new Dictionary<string, object?>();
        if (project.Platform != Domain.Platforms.Web)
        {
            job["app"] = AppTargetRules.Job(project);
        }
        else if (project.SourceType == "Folder" && project.StartApproved && project.StartScript.Length > 0)
        {
            var url = await UrlGuard.ValidateAsync(project.StartUrl, allowLoopback: project.AllowLocalhost, allowPrivate: false);
            var root = PathGuard.Directory(project.RootPath, true, storage.DataDir);
            job["startApp"] = new { cwd = root, script = project.StartScript, url = url.ToString(), npmCli = worker.NpmCliPath };
        }
        else if (project.BaseUrl.Length > 0)
        {
            var url = await UrlGuard.ValidateAsync(project.BaseUrl, project.AllowLocalhost, project.AllowPrivateNetwork);
            job["baseUrl"] = url.ToString();
        }
        else
        {
            var root = PathGuard.Directory(project.RootPath, true, storage.DataDir);
            var serve = project.ServeSubdir.Length > 0 ? PathGuard.Combine(root, project.ServeSubdir) : root;
            if (!Directory.Exists(serve)) throw new ValidationException("靜態輸出資料夾不存在");
            job["staticRoot"] = serve;
        }
        var origins = project.ExtraOrigins.Select(extra => UrlGuard.OriginKey(UrlGuard.Parse(extra))).ToList();
        job["policy"] = new { allowedOrigins = origins, allowLoopback = project.AllowLocalhost, allowPrivate = project.AllowPrivateNetwork };
        if (project.StorageStatePath.Length > 0)
        {
            if (!File.Exists(project.StorageStatePath)) throw new ValidationException("找不到登入狀態（storageState）檔案");
            job["storageStatePath"] = project.StorageStatePath;
        }
        return job;
    }
}
