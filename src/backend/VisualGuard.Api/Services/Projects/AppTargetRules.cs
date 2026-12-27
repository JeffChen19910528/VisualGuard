using System.Text.Json;
using System.Text.RegularExpressions;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Validation of application targets. Testing one runs it, so it needs explicit approval.</summary>
public static partial class AppTargetRules
{
    [GeneratedRegex(@"^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+(/[A-Za-z0-9_.$]+)?$")] private static partial Regex AndroidId();
    [GeneratedRegex(@"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")] private static partial Regex BundleId();
    [GeneratedRegex(@"^[A-Za-z0-9._:-]{1,100}$")] private static partial Regex DeviceName();

    public static void Apply(Project p, ProjectInput i, string dataDir)
    {
        p.AppPath = (i.AppPath ?? "").Trim().Trim('"');
        p.AppId = (i.AppId ?? "").Trim();
        p.DeviceId = (i.DeviceId ?? "").Trim();
        p.AppiumUrl = (i.AppiumUrl ?? "").Trim();
        if (!p.AuthorizationConfirmed) throw new ValidationException("請確認您擁有或已獲授權測試此目標");
        if (!i.StartApproved) throw new ValidationException("測試應用程式會執行或安裝它，請勾選核准");
        p.StartApproved = true;
        if (p.DeviceId.Length > 0 && !DeviceName().IsMatch(p.DeviceId)) throw new ValidationException("裝置序號格式不正確");

        switch (p.Platform)
        {
            case Platforms.Windows:
                if (!OperatingSystem.IsWindows()) throw new ValidationException("Windows 桌面程式只能在 Windows 版 VisualGuard 測試");
                LocalPath(p.AppPath, dataDir);
                if (!File.Exists(p.AppPath) || !p.AppPath.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) throw new ValidationException("請指定存在的 .exe 檔案");
                break;
            case Platforms.Electron:
                LocalPath(p.AppPath, dataDir);
                if (!File.Exists(p.AppPath) && !File.Exists(Path.Combine(p.AppPath, "package.json"))) throw new ValidationException("請指定打包後的執行檔，或含 package.json 的 Electron 專案資料夾");
                break;
            case Platforms.Android:
                if (!AndroidId().IsMatch(p.AppId)) throw new ValidationException("請輸入套件名稱，例如 com.example.app 或 com.example.app/.MainActivity");
                if (p.AppPath.Length > 0)
                {
                    LocalPath(p.AppPath, dataDir);
                    if (!File.Exists(p.AppPath) || !p.AppPath.EndsWith(".apk", StringComparison.OrdinalIgnoreCase)) throw new ValidationException("請指定存在的 .apk 檔案，或留空表示裝置上已安裝");
                }
                break;
            case Platforms.Ios:
                if (!OperatingSystem.IsMacOS()) throw new ValidationException("iOS App 只能在 macOS 版 VisualGuard 測試（需要 Xcode 模擬器）");
                if (!BundleId().IsMatch(p.AppId)) throw new ValidationException("請輸入 Bundle ID，例如 com.example.app");
                if (p.AppPath.Length > 0)
                {
                    LocalPath(p.AppPath, dataDir);
                    if (!Directory.Exists(p.AppPath) || !p.AppPath.EndsWith(".app", StringComparison.OrdinalIgnoreCase)) throw new ValidationException("請指定模擬器用的 .app 資料夾，或留空表示已安裝");
                }
                if (p.AppiumUrl.Length > 0 && !(Uri.TryCreate(p.AppiumUrl, UriKind.Absolute, out var url) && url.Scheme == "http" && url.IsLoopback))
                    throw new ValidationException("Appium 網址必須是本機的 http 位址");
                break;
        }
    }

    private static void LocalPath(string path, string dataDir)
    {
        if (path.Length == 0 || !Path.IsPathFullyQualified(path) || path.StartsWith(@"\\") || path.StartsWith("//")) throw new ValidationException("請輸入本機的完整絕對路徑");
        if (PathGuard.IsInside(dataDir, path)) throw new ValidationException("不可與 VisualGuard 資料夾重疊");
    }

    /// <summary>The window or screen sizes used when a run does not name any.</summary>
    public static List<ViewportDef> DefaultViewports(string platform) => platform switch
    {
        Platforms.Windows => [new("Window", 1280, 800), new("Small", 800, 600)],
        Platforms.Electron => [new("Window", 1280, 800), new("Narrow", 800, 600)],
        // "Device" keeps the real screen; the worker reports the measured size.
        _ => [new("Device", 412, 915)],
    };

    public static object Job(Project p) => new
    {
        path = p.AppPath.Length > 0 ? p.AppPath : null,
        id = p.AppId.Length > 0 ? p.AppId : null,
        device = p.DeviceId.Length > 0 ? p.DeviceId : null,
        appiumUrl = p.AppiumUrl.Length > 0 ? p.AppiumUrl : null,
    };
}
