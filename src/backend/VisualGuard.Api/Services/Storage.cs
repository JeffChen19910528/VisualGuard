using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Managed workspace. Database paths are stored as "kind/relative" and resolved against the configured root.</summary>
public class Storage
{
    public static readonly string[] Kinds = ["screenshots", "baselines", "reports"];
    private readonly Dictionary<string, string> _roots = new();
    public string DataDir { get; }
    public string JobsDir => Path.Combine(DataDir, "jobs");
    public string BackupsDir => Path.Combine(DataDir, "backups");
    public string DbPath => Path.Combine(DataDir, "visualguard.db");

    public Storage(string dataDir)
    {
        DataDir = Path.GetFullPath(dataDir);
        foreach (var dir in new[] { DataDir, JobsDir, BackupsDir }) Directory.CreateDirectory(dir);
        Apply(new AppSettings());
    }

    public void Apply(AppSettings settings)
    {
        Set("screenshots", settings.ScreenshotDir);
        Set("baselines", settings.BaselineDir);
        Set("reports", settings.ReportDir);
    }

    private void Set(string kind, string custom)
    {
        _roots[kind] = string.IsNullOrWhiteSpace(custom) ? Path.Combine(DataDir, kind) : Path.GetFullPath(custom);
        Directory.CreateDirectory(_roots[kind]);
    }

    public string Root(string kind) => _roots[kind];

    public string Resolve(string stored)
    {
        var parts = stored.Replace('\\', '/').Split('/', 2);
        if (parts.Length != 2 || !_roots.TryGetValue(parts[0], out var root)) throw new ValidationException("不合法的檔案路徑");
        return PathGuard.Combine(root, parts[1]);
    }

    public string? ToStored(string? fullPath)
    {
        if (string.IsNullOrEmpty(fullPath)) return null;
        foreach (var (kind, root) in _roots)
            if (PathGuard.IsInside(root, fullPath)) return $"{kind}/{Path.GetRelativePath(root, fullPath).Replace('\\', '/')}";
        return null;
    }

    public void Delete(string? stored)
    {
        if (stored is null) return;
        try { File.Delete(Resolve(stored)); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    public static void CopyTree(string from, string to)
    {
        if (!Directory.Exists(from)) return;
        foreach (var file in Directory.EnumerateFiles(from, "*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint }))
        {
            var target = Path.Combine(to, Path.GetRelativePath(from, file));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target, true);
        }
    }
}
