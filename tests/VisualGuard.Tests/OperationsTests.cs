using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace VisualGuard.Tests;

[Trait("Category", "EndToEnd")]
public class OperationsTests(AppFixture app) : IClassFixture<AppFixture>
{
    private static int FreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    [Fact]
    public async Task Url_target_with_saved_login_state()
    {
        var port = FreePort();
        using var server = new HttpListener();
        server.Prefixes.Add($"http://127.0.0.1:{port}/");
        server.Start();
        _ = Task.Run(async () =>
        {
            while (server.IsListening)
            {
                HttpListenerContext context;
                try { context = await server.GetContextAsync(); } catch { return; }
                var signedIn = context.Request.Cookies["session"]?.Value == "ok";
                context.Response.StatusCode = signedIn ? 200 : 401;
                context.Response.ContentType = "text/html; charset=utf-8";
                var body = Encoding.UTF8.GetBytes("<!doctype html><html lang=\"en\"><head><title>Members</title><meta name=\"viewport\" content=\"width=device-width\"></head><body><main><h1>Hi</h1></main></body></html>");
                await context.Response.OutputStream.WriteAsync(body);
                context.Response.Close();
            }
        });
        var state = Path.Combine(app.Site, "state.json");
        File.WriteAllText(state, """{"cookies":[{"name":"session","value":"ok","domain":"127.0.0.1","path":"/","expires":-1,"httpOnly":true,"secure":false,"sameSite":"Lax"}],"origins":[]}""");
        try
        {
            var id = (await app.Post("/api/projects", new { name = "Url", sourceType = "Url", baseUrl = $"http://127.0.0.1:{port}/", allowLocalhost = true, authorizationConfirmed = true, storageStatePath = state })).GetProperty("id").GetInt32();
            var run = await app.WaitForRun((await app.Post($"/api/projects/{id}/runs", new { })).GetProperty("id").GetInt32());
            Assert.Equal("Completed", run.GetProperty("run").GetProperty("status").GetString());
            Assert.True(run.GetProperty("summary").GetProperty("passed").GetInt32() > 0);
        }
        finally { server.Stop(); }
    }

    [Fact]
    public async Task Approved_start_script_is_run_tested_and_stopped()
    {
        var root = Directory.CreateTempSubdirectory("vg-app-").FullName;
        var port = FreePort();
        try
        {
            File.WriteAllText(Path.Combine(root, "server.cjs"), $"require('http').createServer((q,r)=>{{r.setHeader('content-type','text/html');r.end('<!doctype html><title>dev</title><h1>dev</h1>')}}).listen({port},'127.0.0.1')");
            File.WriteAllText(Path.Combine(root, "package.json"), """{"scripts":{"dev":"node server.cjs"}}""");
            var id = (await app.Post("/api/projects", new { name = "Script", sourceType = "Folder", rootPath = root, startScript = "dev", startUrl = $"http://127.0.0.1:{port}/", startApproved = true, allowLocalhost = true })).GetProperty("id").GetInt32();
            var run = await app.WaitForRun((await app.Post($"/api/projects/{id}/runs", new { })).GetProperty("id").GetInt32());
            Assert.Null(run.GetProperty("run").GetProperty("error").GetString());
            Assert.Equal("Completed", run.GetProperty("run").GetProperty("status").GetString());
            using var probe = new TcpClient();
            await Assert.ThrowsAnyAsync<SocketException>(() => probe.ConnectAsync(IPAddress.Loopback, port));
        }
        finally { try { Directory.Delete(root, true); } catch (IOException) { } }
    }

    [Fact]
    public async Task Baseline_route_report_and_storage_management()
    {
        var id = (await app.Post("/api/projects", new { name = "Manage", sourceType = "Folder", rootPath = app.Site })).GetProperty("id").GetInt32();
        var route = (await app.Post($"/api/projects/{id}/routes", new { path = "/about.html" })).GetProperty("id").GetInt32();
        var viewports = new[] { new { name = "Desktop", width = 800, height = 600 } };
        for (var i = 0; i < 2; i++)
        {
            var run = (await app.Post($"/api/projects/{id}/runs", new { viewports })).GetProperty("id").GetInt32();
            await app.WaitForRun(run);
            await app.Post($"/api/runs/{run}/baselines");
        }
        var baselines = (await app.Get($"/api/baselines?projectId={id}")).EnumerateArray().Select(x => x.GetProperty("baseline")).ToList();
        Assert.Equal(2, baselines.Count);
        var newest = baselines[0].GetProperty("id").GetInt32();
        var oldest = baselines[1].GetProperty("id").GetInt32();

        var compare = await app.Post("/api/compare", new { before = $"baseline:{oldest}", after = $"baseline:{newest}" });
        Assert.Equal(0, compare.GetProperty("diffPixels").GetInt32());
        var rects = await app.Put($"/api/baselines/{newest}", new { rects = new[] { new { x = 0, y = 0, width = 10, height = 10 } } });
        Assert.Contains("\"width\":10", rects.GetProperty("rectsJson").GetString());
        Assert.True((await app.Put($"/api/baselines/{oldest}", new { active = true })).GetProperty("active").GetBoolean());
        Assert.False((await app.Get($"/api/baselines?projectId={id}")).EnumerateArray().First().GetProperty("baseline").GetProperty("active").GetBoolean());

        // Moving the screenshot folder keeps existing evidence readable.
        var moved = Directory.CreateTempSubdirectory("vg-moved-").FullName;
        var settings = (await app.Get("/api/settings")).GetProperty("settings");
        var changed = System.Text.Json.Nodes.JsonNode.Parse(settings.GetRawText())!;
        changed["screenshotDir"] = moved;
        await app.Put("/api/settings", changed);
        var shot = compare.GetProperty("diffPath").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await app.Client.GetAsync($"/api/files?path={Uri.EscapeDataString(shot)}")).StatusCode);
        Assert.NotEmpty(Directory.EnumerateFiles(moved, "*.png", SearchOption.AllDirectories));
        changed["screenshotDir"] = "";
        await app.Put("/api/settings", changed);

        Assert.Equal(HttpStatusCode.NoContent, (await app.Client.DeleteAsync($"/api/baselines/{newest}")).StatusCode);
        var report = (await app.Post("/api/reports", new { type = "history", format = "csv", projectId = id })).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.NoContent, (await app.Client.DeleteAsync($"/api/reports/{report}")).StatusCode);
        Assert.False((await app.Put($"/api/routes/{route}", new { enabled = false })).GetProperty("enabled").GetBoolean());
        Assert.Equal(HttpStatusCode.NoContent, (await app.Client.DeleteAsync($"/api/routes/{route}")).StatusCode);
        Directory.Delete(moved, true);
    }
}
