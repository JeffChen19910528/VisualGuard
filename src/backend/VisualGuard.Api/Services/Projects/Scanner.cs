using System.Text.Json;
using System.Text.RegularExpressions;

namespace VisualGuard.Api.Services;

public record ScannedRoute(string Path, string Source, bool Dynamic);
public record StaticFinding(string RuleId, string File, int Line, string Message);

public class ScanResult
{
    public string Framework { get; set; } = "Static HTML";
    public int FileCount { get; set; }
    public bool Truncated { get; set; }
    public Dictionary<string, int> FilesByType { get; set; } = [];
    public List<string> Directories { get; set; } = [];
    public List<string> EntryPoints { get; set; } = [];
    public List<string> Components { get; set; } = [];
    public int AssetCount { get; set; }
    public List<string> Scripts { get; set; } = [];
    public List<string> Dependencies { get; set; } = [];
    public string SuggestedServeSubdir { get; set; } = "";
    public List<ScannedRoute> Routes { get; set; } = [];
    public List<StaticFinding> Findings { get; set; } = [];
    public List<string> Warnings { get; set; } = [];
}

/// <summary>Read-only source scan. Never writes to the target and never follows links out of it.</summary>
public static partial class Scanner
{
    private const int MaxFiles = 5000;
    private const long MaxFileBytes = 1_000_000;
    private static readonly HashSet<string> Skipped = new(StringComparer.OrdinalIgnoreCase)
        { "node_modules", ".git", "dist", "build", "out", ".next", ".nuxt", ".angular", "coverage", "bin", "obj", ".vs", ".idea", "vendor" };

    [GeneratedRegex("""(?<![\w-])path\s*[:=]\s*\{?\s*(['"`])([^'"`$\r\n]{0,120})\1""")] private static partial Regex RoutePath();
    [GeneratedRegex("""(?<![\w-])(min-width|width)\s*:\s*(\d{3,5})px""", RegexOptions.IgnoreCase)] private static partial Regex FixedWidth();
    [GeneratedRegex("""<meta[^>]+name\s*=\s*['"]viewport['"]""", RegexOptions.IgnoreCase)] private static partial Regex ViewportMeta();

    public static ScanResult Scan(string root)
    {
        var result = new ScanResult();
        var files = Enumerate(root, result).ToList();
        result.FileCount = files.Count;
        result.Directories = Directory.EnumerateDirectories(root).Select(d => Path.GetFileName(d)!).Where(d => !Skipped.Contains(d)).Order().Take(100).ToList();
        ReadPackage(root, result);
        var isStatic = result.Framework == "Static HTML";

        foreach (var file in files)
        {
            var relative = Path.GetRelativePath(root, file).Replace('\\', '/');
            var ext = Path.GetExtension(file).ToLowerInvariant();
            var key = ext.Length == 0 ? "(none)" : ext;
            result.FilesByType[key] = result.FilesByType.GetValueOrDefault(key) + 1;
            if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".svg" or ".webp" or ".ico" or ".woff" or ".woff2") result.AssetCount++;
            var name = Path.GetFileName(file);
            if (name is "index.html" or "main.ts" or "main.tsx" or "main.js" or "main.jsx" or "index.tsx" or "index.jsx") result.EntryPoints.Add(relative);
            if (ext is ".tsx" or ".jsx" or ".vue" or ".svelte" || name.EndsWith(".component.ts", StringComparison.Ordinal)) result.Components.Add(relative);
            AddFileSystemRoute(relative, result);

            if (ext is not (".html" or ".htm" or ".css" or ".scss" or ".js" or ".ts" or ".jsx" or ".tsx" or ".vue") || new FileInfo(file).Length > MaxFileBytes) continue;
            string text;
            try { text = File.ReadAllText(file); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { result.Warnings.Add($"無法讀取 {relative}"); continue; }

            if (ext is ".html" or ".htm")
            {
                if (isStatic) result.Routes.Add(new ScannedRoute("/" + relative, "Static", false));
                if (text.Contains("<html", StringComparison.OrdinalIgnoreCase) && !ViewportMeta().IsMatch(text))
                    result.Findings.Add(new StaticFinding("VG-SRC-002", relative, 1, "HTML 檔案沒有 viewport meta"));
            }
            else if (ext is ".css" or ".scss") CheckCss(relative, text, result);
            if (!isStatic && ext is ".js" or ".ts" or ".jsx" or ".tsx" && LooksLikeRouter(name, text))
                foreach (Match match in RoutePath().Matches(text)) AddRoute(result, match.Groups[2].Value, "SourceCode");
        }

        result.Routes = result.Routes.DistinctBy(r => r.Path).Take(300).ToList();
        result.Components = result.Components.Take(500).ToList();
        result.Findings = result.Findings.Take(100).ToList();
        if (!File.Exists(Path.Combine(root, "index.html")) || !isStatic)
            result.SuggestedServeSubdir = new[] { "dist", "build", "out", "public" }.FirstOrDefault(d => File.Exists(Path.Combine(root, d, "index.html"))) ?? "";
        if (!isStatic && result.SuggestedServeSubdir.Length == 0)
            result.Warnings.Add("找不到建置輸出（dist/build/out）。請自行建置、提供開發伺服器 URL，或設定並核准啟動腳本。");
        return result;
    }

    private static IEnumerable<string> Enumerate(string root, ScanResult result)
    {
        var queue = new Queue<string>([root]);
        var count = 0;
        var options = new EnumerationOptions { AttributesToSkip = FileAttributes.ReparsePoint, IgnoreInaccessible = true };
        while (queue.Count > 0)
        {
            var dir = queue.Dequeue();
            foreach (var file in Directory.EnumerateFiles(dir, "*", options))
            {
                if (++count > MaxFiles) { result.Truncated = true; result.Warnings.Add($"檔案超過 {MaxFiles} 個，僅掃描部分"); yield break; }
                yield return file;
            }
            foreach (var sub in Directory.EnumerateDirectories(dir, "*", options))
                if (!Skipped.Contains(Path.GetFileName(sub))) queue.Enqueue(sub);
        }
    }

    private static void ReadPackage(string root, ScanResult result)
    {
        var file = Path.Combine(root, "package.json");
        if (!File.Exists(file) || new FileInfo(file).Length > MaxFileBytes) return;
        try
        {
            using var json = JsonDocument.Parse(File.ReadAllText(file));
            foreach (var section in new[] { "dependencies", "devDependencies" })
                if (json.RootElement.TryGetProperty(section, out var deps) && deps.ValueKind == JsonValueKind.Object)
                    result.Dependencies.AddRange(deps.EnumerateObject().Select(p => p.Name));
            if (json.RootElement.TryGetProperty("scripts", out var scripts) && scripts.ValueKind == JsonValueKind.Object)
                result.Scripts = scripts.EnumerateObject().Select(p => p.Name).ToList();
        }
        catch (JsonException) { result.Warnings.Add("package.json 不是合法的 JSON"); return; }
        bool Has(string name) => result.Dependencies.Contains(name);
        result.Framework = Has("next") ? "Next.js" : Has("@angular/core") ? "Angular" : Has("vue") ? "Vue" : Has("react") ? "React" : Has("vite") ? "Vite" : "Static HTML";
    }

    private static bool LooksLikeRouter(string name, string text) =>
        name.Contains("rout", StringComparison.OrdinalIgnoreCase) || text.Contains("react-router") || text.Contains("vue-router") || text.Contains("@angular/router") || text.Contains("<Route ");

    private static void AddRoute(ScanResult result, string path, string source)
    {
        if (path.Contains("://") || path.Contains(' ') || path.Contains("..")) return;
        if (!path.StartsWith('/')) path = "/" + path;
        var dynamic = path.Contains(':') || path.Contains('*') || path.Contains('[');
        result.Routes.Add(new ScannedRoute(path, source, dynamic));
    }

    private static void AddFileSystemRoute(string relative, ScanResult result)
    {
        if (result.Framework != "Next.js") return;
        var path = relative.StartsWith("src/") ? relative[4..] : relative;
        var ext = Path.GetExtension(path);
        if (ext is not (".js" or ".jsx" or ".ts" or ".tsx")) return;
        var stem = path[..^ext.Length];
        if (stem.StartsWith("pages/") && !stem.StartsWith("pages/api/") && !Path.GetFileName(stem).StartsWith('_'))
        {
            var route = stem[6..];
            if (route == "index") route = ""; else if (route.EndsWith("/index")) route = route[..^6];
            AddRoute(result, "/" + route, "SourceCode");
        }
        else if (stem.StartsWith("app/") && Path.GetFileName(stem) == "page")
        {
            var parts = stem[4..].Split('/')[..^1].Where(p => !(p.StartsWith('(') && p.EndsWith(')')));
            AddRoute(result, "/" + string.Join('/', parts), "SourceCode");
        }
    }

    private static void CheckCss(string relative, string text, ScanResult result)
    {
        var depth = 0; var mediaDepth = -1; var line = 0;
        foreach (var raw in text.Split('\n'))
        {
            line++;
            if (mediaDepth < 0 && raw.Contains("@media", StringComparison.Ordinal)) mediaDepth = depth;
            else if (mediaDepth < 0)
                foreach (Match match in FixedWidth().Matches(raw))
                    if (int.Parse(match.Groups[2].Value) >= 480)
                        result.Findings.Add(new StaticFinding("VG-SRC-001", relative, line, $"固定寬度 {match.Groups[1].Value}: {match.Groups[2].Value}px"));
            depth += raw.Count(c => c == '{') - raw.Count(c => c == '}');
            if (mediaDepth >= 0 && depth <= mediaDepth && raw.Contains('}')) mediaDepth = -1;
        }
    }
}
