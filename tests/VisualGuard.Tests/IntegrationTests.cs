using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace VisualGuard.Tests;

public sealed class AppFixture : IDisposable
{
    public string Data { get; } = Directory.CreateTempSubdirectory("vg-data-").FullName;
    public string Site { get; } = Directory.CreateTempSubdirectory("vg-site-").FullName;
    public WebApplicationFactory<Program> Factory { get; }
    public HttpClient Client { get; }

    public static string RepoRoot
    {
        get
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "scripts", "start.ps1"))) dir = dir.Parent;
            return dir!.FullName;
        }
    }

    public AppFixture()
    {
        // A private copy, so tests can change the page and check the original stays untouched.
        var source = Path.Combine(RepoRoot, "fixtures", "demo-site");
        foreach (var file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories))
        {
            var target = Path.Combine(Site, Path.GetRelativePath(source, file));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target);
        }
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseSetting("VisualGuard:DataDir", Data));
        Client = Factory.CreateClient();
        Client.DefaultRequestHeaders.Add("X-Api-Token", File.ReadAllText(Path.Combine(Data, "api-token")));
    }

    public string HashSite() => string.Join(";", Directory.EnumerateFiles(Site, "*", SearchOption.AllDirectories).Order()
        .Select(f => Path.GetRelativePath(Site, f) + ":" + Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(f)))));

    public async Task<JsonElement> Get(string url) => await Read(await Client.GetAsync(url));
    public async Task<JsonElement> Post(string url, object? body = null) => await Read(await Client.PostAsJsonAsync(url, body ?? new { }));
    public async Task<JsonElement> Put(string url, object body) => await Read(await Client.PutAsJsonAsync(url, body));

    private static async Task<JsonElement> Read(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, $"{response.RequestMessage!.RequestUri}: {(int)response.StatusCode} {text}");
        return text.Length == 0 ? default : JsonDocument.Parse(text).RootElement.Clone();
    }

    public async Task<JsonElement> WaitForRun(int id)
    {
        var deadline = DateTime.UtcNow.AddMinutes(3);
        while (DateTime.UtcNow < deadline)
        {
            var detail = await Get($"/api/runs/{id}");
            if (detail.GetProperty("run").GetProperty("status").GetString() is not ("Queued" or "Running")) return detail;
            await Task.Delay(500);
        }
        throw new TimeoutException($"run {id}");
    }

    public void Dispose()
    {
        Client.Dispose();
        Factory.Dispose();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        foreach (var dir in new[] { Data, Site }) try { Directory.Delete(dir, true); } catch (IOException) { }
    }
}

[Trait("Category", "Security")]
public class ApiSecurityTests(AppFixture app) : IClassFixture<AppFixture>
{
    [Fact]
    public async Task Requires_the_token()
    {
        using var anonymous = app.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/projects")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anonymous.GetAsync("/api/health")).StatusCode);
    }

    [Fact]
    public async Task Refuses_foreign_host_names()
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "/api/projects");
        request.Headers.Host = "attacker.example";
        Assert.Equal((HttpStatusCode)421, (await app.Client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task Refuses_cross_origin_writes()
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/backups");
        request.Headers.Add("Origin", "http://attacker.example");
        Assert.Equal(HttpStatusCode.Forbidden, (await app.Client.SendAsync(request)).StatusCode);
    }

    [Theory]
    [InlineData("screenshots/../../api-token")]
    [InlineData("../visualguard.db")]
    [InlineData("screenshots/C:/Windows/win.ini")]
    [InlineData("reports/x.png")]
    public async Task File_endpoint_cannot_leave_managed_folders(string path)
    {
        var response = await app.Client.GetAsync($"/api/files?path={Uri.EscapeDataString(path)}");
        Assert.False(response.IsSuccessStatusCode);
    }

    [Theory]
    [InlineData("http://169.254.169.254/latest/meta-data/")]
    [InlineData("http://127.0.0.1:5280/")]
    [InlineData("http://192.168.1.1/")]
    [InlineData("file:///C:/")]
    public async Task Project_urls_are_validated(string url)
    {
        var response = await app.Client.PostAsJsonAsync("/api/projects", new { name = "ssrf", sourceType = "Url", baseUrl = url, authorizationConfirmed = true });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Url_targets_need_an_authorization_confirmation()
    {
        var response = await app.Client.PostAsJsonAsync("/api/projects", new { name = "x", sourceType = "Url", baseUrl = "http://127.0.0.1:1/", allowLocalhost = true });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("dev & calc")]
    [InlineData("dev;rm -rf")]
    [InlineData("$(whoami)")]
    public async Task Start_script_cannot_inject_commands(string script)
    {
        var response = await app.Client.PostAsJsonAsync("/api/projects", new { name = "cmd", sourceType = "Folder", rootPath = app.Site, startScript = script });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Restore_rejects_arbitrary_names() =>
        Assert.Equal(HttpStatusCode.BadRequest, (await app.Client.PostAsync("/api/backups/..%5Cevil.zip/restore", null)).StatusCode);
}

/// <summary>The acceptance flow against the real worker, browser, database and files.</summary>
[Trait("Category", "EndToEnd")]
public class WorkflowTests(AppFixture app) : IClassFixture<AppFixture>
{
    [Fact]
    public async Task Full_local_workflow()
    {
        var original = app.HashSite();
        var project = await app.Post("/api/projects", new { name = "Fixture", sourceType = "Folder", rootPath = app.Site, scrollSelectors = new[] { ".table-scroll" } });
        var projectId = project.GetProperty("id").GetInt32();

        var scan = await app.Post($"/api/projects/{projectId}/scan");
        Assert.Equal("Completed", scan.GetProperty("status").GetString());

        var discovery = await app.Post($"/api/projects/{projectId}/discover");
        Assert.Equal("Completed", (await app.WaitForRun(discovery.GetProperty("id").GetInt32())).GetProperty("run").GetProperty("status").GetString());
        var routes = (await app.Get($"/api/projects/{projectId}/routes")).EnumerateArray().ToList();
        Assert.Contains(routes, r => r.GetProperty("path").GetString() == "/overflow.html");
        Assert.Contains(routes, r => r.GetProperty("path").GetString() == "/missing.html" && r.GetProperty("loadStatus").GetString() == "Failed");
        // A link that would log the user out is never followed by the crawler.
        Assert.DoesNotContain(routes, r => r.GetProperty("path").GetString() == "/logout.html" && r.GetProperty("source").GetString() == "Crawl");

        var viewports = new[] { new { name = "Desktop", width = 1366, height = 768, dpr = 1, touch = false }, new { name = "Tablet", width = 768, height = 1024, dpr = 1, touch = true }, new { name = "Mobile", width = 375, height = 667, dpr = 2, touch = true } };
        var first = (await app.Post($"/api/projects/{projectId}/runs", new { browsers = new[] { "chromium" }, viewports })).GetProperty("id").GetInt32();
        var detail = await app.WaitForRun(first);
        Assert.Equal("CompletedWithErrors", detail.GetProperty("run").GetProperty("status").GetString()); // missing.html fails to load
        Assert.True(detail.GetProperty("checks").GetProperty("Blocked").GetInt32() > 0);
        Assert.True(detail.GetProperty("checks").GetProperty("NotAssessed").GetInt32() > 0); // no baseline yet

        var issues = (await app.Get($"/api/issues?projectId={projectId}")).EnumerateArray().Select(x => x.GetProperty("issue")).ToList();
        foreach (var rule in new[] { "VG-LAY-001", "VG-LAY-003", "VG-LAY-004", "VG-LAY-005", "VG-IMG-001", "VG-IMG-002", "VG-A11Y-002", "VG-A11Y-003", "VG-RUN-001", "VG-RUN-002", "VG-RUN-003", "VG-RUN-004", "VG-RSP-001", "VG-RSP-003" })
            Assert.Contains(issues, i => i.GetProperty("ruleId").GetString() == rule);
        Assert.DoesNotContain(issues, i => i.GetProperty("route").GetString() == "/about.html");
        Assert.DoesNotContain(issues, i => i.GetProperty("description").GetString()!.Contains("abc123"));
        var sample = issues.First(i => i.GetProperty("ruleId").GetString() == "VG-LAY-001");
        var image = await app.Client.GetAsync($"/api/files?path={Uri.EscapeDataString(sample.GetProperty("screenshot").GetString()!)}");
        Assert.Equal("image/png", image.Content.Headers.ContentType!.MediaType);

        // Baseline, identical rerun, then a deliberate visual change.
        var approved = await app.Post($"/api/runs/{first}/baselines");
        Assert.True(approved.GetProperty("approved").GetInt32() >= 24);
        var second = (await app.Post($"/api/projects/{projectId}/runs", new { browsers = new[] { "chromium" }, viewports })).GetProperty("id").GetInt32();
        await app.WaitForRun(second);
        var cases = (await app.Get($"/api/runs/{second}/cases")).EnumerateArray().ToList();
        Assert.All(cases.Where(c => c.GetProperty("visual").ValueKind == JsonValueKind.Object), c => Assert.Equal("Match", c.GetProperty("visual").GetProperty("status").GetString()));
        Assert.Equal(original, app.HashSite());
        // Unchanged pages must yield the same issue identities, although the static server's port differs per run.
        var rerun = await app.Get($"/api/runs/compare?a={first}&b={second}");
        Assert.Equal(0, rerun.GetProperty("added").GetArrayLength());
        Assert.Equal(0, rerun.GetProperty("resolved").GetArrayLength());

        var about = Path.Combine(app.Site, "about.html");
        File.WriteAllText(about, File.ReadAllText(about).Replace("這一頁沒有刻意加入任何問題。", "內容已經改變，視覺回歸應該要發現。"));
        var routeId = routes.First(r => r.GetProperty("path").GetString() == "/about.html").GetProperty("id").GetInt32();
        var third = (await app.Post($"/api/projects/{projectId}/runs", new { routeIds = new[] { routeId }, browsers = new[] { "chromium" }, viewports })).GetProperty("id").GetInt32();
        await app.WaitForRun(third);
        var changed = (await app.Get($"/api/runs/{third}/cases")).EnumerateArray().ToList();
        Assert.All(changed, c => Assert.Equal("Different", c.GetProperty("visual").GetProperty("status").GetString()));
        Assert.NotEqual("[]", changed[0].GetProperty("visual").GetProperty("regionsJson").GetString());

        // Issue management and verification: a fixed page resolves, an unfixed one does not.
        var overlap = issues.First(i => i.GetProperty("ruleId").GetString() == "VG-LAY-003" && i.GetProperty("viewport").GetString() == "Desktop");
        var overlapId = overlap.GetProperty("id").GetInt32();
        Assert.Equal("Confirmed", (await app.Put($"/api/issues/{overlapId}", new { status = "Confirmed", note = "已重現" })).GetProperty("status").GetString());
        await app.WaitForRun((await app.Post($"/api/issues/{overlapId}/verify")).GetProperty("id").GetInt32());
        var verified = (await app.Get($"/api/issues/{overlapId}")).GetProperty("issue");
        Assert.Equal("Confirmed", verified.GetProperty("status").GetString());
        Assert.Contains("仍然存在", verified.GetProperty("verificationNote").GetString());

        var page = Path.Combine(app.Site, "overlap.html");
        var broken = File.ReadAllText(page);
        File.WriteAllText(page, broken.Replace("left:80px;top:28px", "left:200px;top:20px"));
        await app.WaitForRun((await app.Post($"/api/issues/{overlapId}/verify")).GetProperty("id").GetInt32());
        Assert.Equal("Fixed", (await app.Get($"/api/issues/{overlapId}")).GetProperty("issue").GetProperty("status").GetString());
        File.WriteAllText(page, broken);
        await app.WaitForRun((await app.Post($"/api/issues/{overlapId}/verify")).GetProperty("id").GetInt32());
        Assert.Equal("Reopened", (await app.Get($"/api/issues/{overlapId}")).GetProperty("issue").GetProperty("status").GetString());

        // History comparison never reports unexecuted checks as resolved.
        var comparison = await app.Get($"/api/runs/compare?a={first}&b={third}");
        Assert.Equal(0, comparison.GetProperty("resolved").GetArrayLength());
        Assert.True(comparison.GetProperty("notAssessed").GetArrayLength() > 0);

        foreach (var type in new[] { "quality", "run", "issues", "accessibility", "visual", "history" })
            foreach (var format in new[] { "html", "json", "csv", "md" })
            {
                var report = await app.Post("/api/reports", new { type, format, projectId });
                var download = await app.Client.GetAsync($"/api/reports/{report.GetProperty("id").GetInt32()}/download");
                var text = await download.Content.ReadAsStringAsync();
                Assert.Contains("Fixture", text);
                if (type == "issues" && format == "html") Assert.Contains("data:image/png;base64,", text);
                if (format == "json") JsonDocument.Parse(text);
            }

        var dashboard = await app.Get("/api/dashboard");
        Assert.Equal(1, dashboard.GetProperty("projects").GetInt32());
        Assert.True(dashboard.GetProperty("openIssues").GetInt32() > 0);
        Assert.True(dashboard.GetProperty("casesNotCompleted").GetInt32() >= 0);

        var backup = (await app.Post("/api/backups")).GetProperty("name").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await app.Client.DeleteAsync($"/api/projects/{projectId}")).StatusCode);
        Assert.Empty((await app.Get("/api/issues")).EnumerateArray());
        Assert.True(File.Exists(about)); // deleting a project never touches the target
        await app.Post($"/api/backups/{backup}/restore");
        Assert.Single((await app.Get("/api/projects")).EnumerateArray());
        Assert.NotEmpty((await app.Get("/api/issues")).EnumerateArray());

        var diagnostics = (await app.Get("/api/diagnostics")).EnumerateArray().ToList();
        Assert.Contains(diagnostics, d => d.GetProperty("name").GetString() == "瀏覽器 chromium" && d.GetProperty("status").GetString() == "OK");
    }

    [Fact]
    public async Task Rescan_closes_static_findings_and_user_severity_wins()
    {
        var root = Directory.CreateTempSubdirectory("vg-static-").FullName;
        try
        {
            File.WriteAllText(Path.Combine(root, "index.html"), "<!doctype html><html lang=\"zh\"><head><title>t</title></head><body><img src=\"data:,\"></body></html>");
            var id = (await app.Post("/api/projects", new { name = "Static", sourceType = "Folder", rootPath = root })).GetProperty("id").GetInt32();
            await app.Post($"/api/projects/{id}/scan");
            var issue = (await app.Get($"/api/issues?projectId={id}"))[0].GetProperty("issue");
            Assert.Equal("VG-SRC-002", issue.GetProperty("ruleId").GetString());

            await app.Put("/api/rules/VG-A11Y-003", new { severity = "Low" });
            var run = (await app.Post($"/api/projects/{id}/runs", new { })).GetProperty("id").GetInt32();
            await app.WaitForRun(run);
            var alt = (await app.Get($"/api/issues?projectId={id}&runId={run}")).EnumerateArray().Select(x => x.GetProperty("issue")).First(i => i.GetProperty("ruleId").GetString() == "VG-A11Y-003");
            Assert.Equal("Low", alt.GetProperty("severity").GetString());

            File.WriteAllText(Path.Combine(root, "index.html"), "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width\"></head></html>");
            await app.Post($"/api/projects/{id}/scan");
            Assert.Equal("Fixed", (await app.Get($"/api/issues/{issue.GetProperty("id").GetInt32()}")).GetProperty("issue").GetProperty("status").GetString());
        }
        finally { Directory.Delete(root, true); }
    }

    [Fact]
    public async Task A_running_test_can_be_cancelled_and_unreachable_targets_do_not_pass()
    {
        var project = await app.Post("/api/projects", new { name = "Unreachable", sourceType = "Url", baseUrl = "http://127.0.0.1:9/", allowLocalhost = true, authorizationConfirmed = true });
        var id = project.GetProperty("id").GetInt32();
        var run = (await app.Post($"/api/projects/{id}/runs", new { })).GetProperty("id").GetInt32();
        var detail = await app.WaitForRun(run);
        Assert.Equal(0, detail.GetProperty("summary").GetProperty("passed").GetInt32());

        var cancel = (await app.Post($"/api/projects/{id}/runs", new { })).GetProperty("id").GetInt32();
        await app.Client.PostAsync($"/api/runs/{cancel}/cancel", null);
        Assert.Equal("Cancelled", (await app.WaitForRun(cancel)).GetProperty("run").GetProperty("status").GetString());
    }
}
