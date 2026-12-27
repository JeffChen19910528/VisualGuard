using System.Net;
using VisualGuard.Api.Security;
using VisualGuard.Api.Services;

namespace VisualGuard.Tests;

[Trait("Category", "Security")]
public class SecurityUnitTests
{
    [Theory]
    [InlineData("127.0.0.1", AddressKind.Loopback)]
    [InlineData("::1", AddressKind.Loopback)]
    [InlineData("::ffff:127.0.0.1", AddressKind.Loopback)]
    [InlineData("10.1.2.3", AddressKind.Private)]
    [InlineData("172.31.0.1", AddressKind.Private)]
    [InlineData("192.168.1.1", AddressKind.Private)]
    [InlineData("fd12::1", AddressKind.Private)]
    [InlineData("169.254.169.254", AddressKind.Forbidden)]
    [InlineData("fd00:ec2::254", AddressKind.Forbidden)]
    [InlineData("100.100.100.200", AddressKind.Forbidden)]
    [InlineData("0.0.0.0", AddressKind.Forbidden)]
    [InlineData("224.0.0.1", AddressKind.Forbidden)]
    [InlineData("fe80::1", AddressKind.Forbidden)]
    [InlineData("2002:7f00:1::", AddressKind.Forbidden)]
    [InlineData("93.184.216.34", AddressKind.Public)]
    [InlineData("2606:2800:220:1::1", AddressKind.Public)]
    public void Classifies_addresses(string ip, AddressKind expected) => Assert.Equal(expected, UrlGuard.Classify(IPAddress.Parse(ip)));

    [Theory]
    [InlineData("file:///C:/Windows/win.ini")]
    [InlineData("ftp://example.com/")]
    [InlineData("javascript:alert(1)")]
    [InlineData("http://user:pass@example.com/")]
    [InlineData("//example.com")]
    public void Rejects_unsafe_urls(string url) => Assert.Throws<ValidationException>(() => UrlGuard.Parse(url));

    [Theory]
    [InlineData("http://127.0.0.1/")]
    [InlineData("http://2130706433/")]
    [InlineData("http://0x7f.1/")]
    [InlineData("http://[::1]/")]
    public async Task Loopback_needs_opt_in_even_when_obfuscated(string url)
    {
        await Assert.ThrowsAsync<ValidationException>(() => UrlGuard.ValidateAsync(url, false, false));
        await UrlGuard.ValidateAsync(url, true, false);
    }

    [Fact]
    public async Task Every_resolved_address_is_checked()
    {
        Task<IPAddress[]> Mixed(string _) => Task.FromResult(new[] { IPAddress.Parse("93.184.216.34"), IPAddress.Parse("10.0.0.5") });
        await Assert.ThrowsAsync<ValidationException>(() => UrlGuard.ValidateAsync("http://rebind.test/", false, false, Mixed));
    }

    [Theory]
    [InlineData("../secret.txt")]
    [InlineData("a/../../secret.txt")]
    [InlineData(@"C:\Windows\win.ini")]
    [InlineData("/etc/passwd")]
    [InlineData("file.png:stream")]
    public void Combine_rejects_escapes(string relative) => Assert.Throws<ValidationException>(() => PathGuard.Combine(Path.GetTempPath(), relative));

    [Theory]
    [InlineData(@"\\server\share")]
    [InlineData(@"C:\")]
    [InlineData(@"C:\Windows\System32")]
    [InlineData("/")]
    [InlineData("/etc")]
    [InlineData("/usr/share")]
    [InlineData("relative/folder")]
    public void Project_directory_rules(string input) => Assert.Throws<ValidationException>(() => PathGuard.Directory(input, false, @"D:\vg-data"));

    [Fact]
    public void Project_directory_cannot_contain_the_data_folder() =>
        Assert.Throws<ValidationException>(() => PathGuard.Directory(Path.GetTempPath(), true, Path.Combine(Path.GetTempPath(), "vg-data")));

    [Fact]
    public void Csv_cells_cannot_start_formulas()
    {
        Assert.Equal("\"'=HYPERLINK(1)\"", CsvReportRenderer.Cell("=HYPERLINK(1)"));
        Assert.Equal("\"a\"\"b\"", CsvReportRenderer.Cell("a\"b"));
    }

    [Theory]
    [InlineData("/ok", true)]
    [InlineData("//evil.example/x", false)]
    [InlineData("http://evil.example/", false)]
    [InlineData("/a\\b", false)]
    public void Manual_routes_stay_on_the_target(string route, bool valid)
    {
        if (valid) Assert.Equal(route, RoutePaths.Clean(route));
        else Assert.Throws<ValidationException>(() => RoutePaths.Clean(route));
    }
}

public class ScannerTests : IDisposable
{
    private readonly string _root = Directory.CreateTempSubdirectory("vg-scan-").FullName;
    public void Dispose() => Directory.Delete(_root, true);

    private void Write(string path, string content)
    {
        var full = Path.Combine(_root, path);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        File.WriteAllText(full, content);
    }

    [Fact]
    public void Detects_static_pages_and_css_risks_but_not_media_queries()
    {
        Write("index.html", "<html><head></head></html>");
        Write("docs/a.html", "<html><head><meta name=\"viewport\" content=\"x\"></head></html>");
        Write("site.css", ".a { width: 900px; max-width: 900px; }\n@media (min-width: 800px) {\n .b { width: 700px; }\n}\n.c { min-width: 600px }");
        Write("node_modules/x/index.html", "<html></html>");
        var result = Scanner.Scan(_root);
        Assert.Equal("Static HTML", result.Framework);
        Assert.Equal(["/docs/a.html", "/index.html"], result.Routes.Select(r => r.Path).Order());
        Assert.Equal(2, result.Findings.Count(f => f.RuleId == "VG-SRC-001"));
        Assert.Equal("index.html", Assert.Single(result.Findings, f => f.RuleId == "VG-SRC-002").File);
    }

    [Theory]
    [InlineData("react", "React", "src/routes.tsx", "const r = [{ path: '/users' }, { path: '/users/:id' }];")]
    [InlineData("vue", "Vue", "src/router.js", "export default [{ path: '/users' }, { path: '/users/:id' }]")]
    [InlineData("@angular/core", "Angular", "src/app.routes.ts", "const routes = [{ path: 'users' }, { path: 'users/:id' }];")]
    public void Detects_framework_routes(string dependency, string framework, string file, string source)
    {
        Write("package.json", "{\"dependencies\":{\"" + dependency + "\":\"1\"},\"scripts\":{\"dev\":\"x\"}}");
        Write(file, source);
        var result = Scanner.Scan(_root);
        Assert.Equal(framework, result.Framework);
        Assert.Contains(result.Routes, r => r.Path == "/users" && !r.Dynamic);
        Assert.Contains(result.Routes, r => r.Path == "/users/:id" && r.Dynamic);
        Assert.Equal(["dev"], result.Scripts);
        Assert.NotEmpty(result.Warnings);
    }

    [Fact]
    public void Detects_next_file_routes()
    {
        Write("package.json", """{"dependencies":{"next":"15","react":"19"}}""");
        foreach (var file in new[] { "pages/index.tsx", "pages/blog/[slug].tsx", "pages/api/x.ts", "app/(shop)/cart/page.tsx" }) Write(file, "export default 1");
        var routes = Scanner.Scan(_root).Routes.Select(r => r.Path).Order().ToList();
        Assert.Equal(["/", "/blog/[slug]", "/cart"], routes);
    }

    [Fact]
    public void Broken_package_json_is_reported_not_thrown()
    {
        Write("package.json", "{ not json");
        Assert.Contains(Scanner.Scan(_root).Warnings, w => w.Contains("package.json"));
    }
}

public class ModelTests
{
    [Theory]
    [InlineData("http://x/a?token=abc&page=2", "http://x/a?token=[redacted]&page=2")]
    [InlineData("/r?api_key=zz#top", "/r?api_key=[redacted]#top")]
    [InlineData("/r?page=2", "/r?page=2")]
    public void Report_text_redacts_secret_parameters(string input, string expected) => Assert.Equal(expected, ReportService.RedactSecrets(input));

    [Fact]
    public void Fingerprint_distinguishes_viewports_and_is_stable()
    {
        var a = IssueFingerprint.Of("VG-LAY-001", "/", "chromium", "Mobile", "#x", "");
        Assert.Equal(a, IssueFingerprint.Of("VG-LAY-001", "/", "chromium", "Mobile", "#x", ""));
        Assert.NotEqual(a, IssueFingerprint.Of("VG-LAY-001", "/", "chromium", "Desktop", "#x", ""));
    }

    [Fact]
    public void Viewport_limits_are_enforced()
    {
        RunService.Validate([new ViewportDef("ok", 375, 667)]);
        Assert.Throws<ValidationException>(() => RunService.Validate([new ViewportDef("huge", 9999, 667)]));
        Assert.Throws<ValidationException>(() => RunService.Validate([new ViewportDef("a", 375, 667), new ViewportDef("a", 400, 700)]));
    }
}
