using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

public record ViewportDef(string Name, int Width, int Height, double Dpr = 1, bool Touch = false);

public class AppSettings
{
    public List<string> Browsers { get; set; } = ["chromium"];
    public List<ViewportDef> Viewports { get; set; } =
    [
        new("Desktop", 1366, 768), new("Tablet", 768, 1024, 1, true), new("Mobile", 375, 667, 2, true),
    ];
    public int TimeoutMs { get; set; } = 30000;
    public int RunTimeoutMinutes { get; set; } = 30;
    public double PixelThreshold { get; set; } = 0.1;
    public double MaxDiffRatio { get; set; } = 0.001;
    public string ScreenshotDir { get; set; } = "";
    public string BaselineDir { get; set; } = "";
    public string ReportDir { get; set; } = "";
}

public static class SettingsStore
{
    public static async Task<AppSettings> LoadAsync(AppDb db)
    {
        var row = await db.SystemSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Key == "app");
        return row is null ? new AppSettings() : System.Text.Json.JsonSerializer.Deserialize<AppSettings>(row.Value, Json.Options) ?? new AppSettings();
    }

    public static async Task SaveAsync(AppDb db, AppSettings settings)
    {
        var row = await db.SystemSettings.FindAsync("app");
        if (row is null) db.SystemSettings.Add(row = new SystemSetting { Key = "app" });
        row.Value = System.Text.Json.JsonSerializer.Serialize(settings, Json.Options);
        await db.SaveChangesAsync();
    }
}

public static class Json
{
    public static readonly System.Text.Json.JsonSerializerOptions Options = new(System.Text.Json.JsonSerializerDefaults.Web);
}
