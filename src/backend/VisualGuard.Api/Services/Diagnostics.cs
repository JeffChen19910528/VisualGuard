using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

public record DiagnosticCheck(string Name, string Status, string Detail);

public class Diagnostics(AppDb db, Storage storage, IBrowserWorker worker)
{
    public async Task<List<DiagnosticCheck>> RunAsync(CancellationToken cancel)
    {
        var checks = new List<DiagnosticCheck>
        {
            new(".NET 執行環境", "OK", Environment.Version.ToString()),
            new("作業系統", "OK", Environment.OSVersion.VersionString),
            new("Node.js", File.Exists(worker.NodePath) ? "OK" : "Error", worker.NodePath),
            new("瀏覽器 Worker", File.Exists(worker.ScriptPath) ? "OK" : "Error", worker.ScriptPath),
        };
        var adb = AdbPath();
        checks.Add(new("Android 工具 (adb)", adb is null ? "Warning" : "OK", adb ?? "未找到；只有測試 Android App 時需要（設定 ANDROID_HOME）"));
        var pending = (await db.Database.GetPendingMigrationsAsync(cancel)).ToList();
        checks.Add(new("資料庫", pending.Count == 0 ? "OK" : "Error", $"{storage.DbPath}（待套用 Migration：{pending.Count}）"));
        foreach (var kind in Storage.Kinds)
        {
            try
            {
                var probe = Path.Combine(storage.Root(kind), $".probe-{Guid.NewGuid():N}");
                await File.WriteAllTextAsync(probe, "", cancel); File.Delete(probe);
                checks.Add(new($"儲存位置 {kind}", "OK", storage.Root(kind)));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { checks.Add(new($"儲存位置 {kind}", "Error", e.Message)); }
        }
        var free = new DriveInfo(Path.GetPathRoot(storage.DataDir)!).AvailableFreeSpace;
        checks.Add(new("磁碟剩餘空間", free > 1L << 30 ? "OK" : "Warning", $"{free / (1L << 30)} GB"));
        try
        {
            await worker.RunAsync(new { type = "probe", outDir = storage.JobsDir }, e =>
            {
                var ok = e.GetProperty("available").GetBoolean();
                checks.Add(new($"瀏覽器 {e.GetProperty("name").GetString()}", ok ? "OK" : "Warning",
                    ok ? e.GetProperty("version").GetString()! : $"未安裝或無法啟動：{e.GetProperty("error").GetString()}"));
                return Task.CompletedTask;
            }, TimeSpan.FromSeconds(90), cancel);
        }
        catch (WorkerException e) { checks.Add(new("瀏覽器偵測", "Error", e.Message)); }
        return checks;
    }

    private static string? AdbPath()
    {
        var exe = OperatingSystem.IsWindows() ? "adb.exe" : "adb";
        var sdk = Environment.GetEnvironmentVariable("ANDROID_HOME") ?? Environment.GetEnvironmentVariable("ANDROID_SDK_ROOT");
        var inSdk = sdk is null ? null : Path.Combine(sdk, "platform-tools", exe);
        return File.Exists(inSdk) ? inSdk : WorkerClient.FindOnPath(exe);
    }
}
