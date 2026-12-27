namespace VisualGuard.Api.Security;

public class ValidationException(string message) : Exception(message);

public static class PathGuard
{
    private static readonly StringComparison Cmp = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    // Linux and macOS have no "special folder" for the system, so it is listed.
    private static readonly string[] UnixSystemFolders = ["/bin", "/boot", "/dev", "/etc", "/proc", "/sbin", "/sys", "/usr", "/System", "/private/etc"];

    public static bool IsInside(string parent, string child)
    {
        var p = Path.TrimEndingDirectorySeparator(Path.GetFullPath(parent)) + Path.DirectorySeparatorChar;
        var c = Path.TrimEndingDirectorySeparator(Path.GetFullPath(child)) + Path.DirectorySeparatorChar;
        return c.StartsWith(p, Cmp);
    }

    /// <summary>Joins an untrusted relative path under a root, rejecting anything that escapes it.</summary>
    public static string Combine(string root, string relative)
    {
        if (string.IsNullOrWhiteSpace(relative) || Path.IsPathRooted(relative) || relative.Contains(':') || relative.Contains('\0'))
            throw new ValidationException("不合法的檔案路徑");
        var full = Path.GetFullPath(Path.Combine(root, relative));
        if (!IsInside(root, full)) throw new ValidationException("檔案路徑超出允許範圍");
        return full;
    }

    /// <summary>Validates a directory the user asks VisualGuard to read or write.</summary>
    public static string Directory(string? input, bool mustExist, string dataDir)
    {
        var value = (input ?? "").Trim();
        if (value.Length == 0 || !Path.IsPathFullyQualified(value)) throw new ValidationException("請輸入完整的絕對路徑");
        if (value.StartsWith(@"\\") || value.StartsWith("//")) throw new ValidationException("不支援網路（UNC）或裝置路徑");
        var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(value));
        if (Path.GetPathRoot(full) is { } root && Path.TrimEndingDirectorySeparator(root).Equals(full, Cmp))
            throw new ValidationException("不可使用磁碟根目錄");
        if (System.IO.Directory.Exists(full))
        {
            var target = new DirectoryInfo(full).ResolveLinkTarget(true);
            if (target is not null) full = target.FullName;
        }
        else if (mustExist) throw new ValidationException("資料夾不存在");
        foreach (var folder in new[] { Environment.SpecialFolder.Windows, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
        {
            var system = Environment.GetFolderPath(folder);
            if (system.Length > 0 && IsInside(system, full)) throw new ValidationException("不可使用系統資料夾");
        }
        if (!OperatingSystem.IsWindows() && UnixSystemFolders.Any(system => IsInside(system, full))) throw new ValidationException("不可使用系統資料夾");
        if (IsInside(dataDir, full) || IsInside(full, dataDir)) throw new ValidationException("不可與 VisualGuard 資料夾重疊");
        return full;
    }
}
