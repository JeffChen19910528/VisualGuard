using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Validates and applies application settings, moving evidence when a storage folder changes.</summary>
public class SettingsService(AppDb db, Storage storage)
{
    public async Task<AppSettings> SaveAsync(AppSettings input)
    {
        RunService.Validate(input.Viewports);
        if (input.Browsers.Count == 0 || input.Browsers.Any(b => !Vocabulary.Browsers.Contains(b))) throw new ValidationException("請至少選擇一個支援的瀏覽器");
        input.TimeoutMs = Math.Clamp(input.TimeoutMs, 3000, 120000);
        input.RunTimeoutMinutes = Math.Clamp(input.RunTimeoutMinutes, 1, 240);
        input.PixelThreshold = Math.Clamp(input.PixelThreshold, 0, 1);
        input.MaxDiffRatio = Math.Clamp(input.MaxDiffRatio, 0, 1);
        if (await db.TestRuns.AnyAsync(r => Vocabulary.ActiveRunStatuses.Contains(r.Status))) throw new ValidationException("測試執行中，無法變更設定");
        input.ScreenshotDir = Custom(input.ScreenshotDir); input.BaselineDir = Custom(input.BaselineDir); input.ReportDir = Custom(input.ReportDir);
        var dirs = new[] { input.ScreenshotDir, input.BaselineDir, input.ReportDir }.Where(d => d.Length > 0).ToList();
        if (dirs.Any(a => dirs.Count(b => PathGuard.IsInside(a, b)) > 1)) throw new ValidationException("三個儲存位置不可相同或互相包含");
        var before = Storage.Kinds.ToDictionary(k => k, storage.Root);
        storage.Apply(input);
        // Existing evidence moves with the setting; originals are left in place.
        foreach (var kind in Storage.Kinds) if (before[kind] != storage.Root(kind)) Storage.CopyTree(before[kind], storage.Root(kind));
        await SettingsStore.SaveAsync(db, input);
        return input;
    }

    private string Custom(string? input) => string.IsNullOrWhiteSpace(input) ? "" : PathGuard.Directory(input, false, storage.DataDir);
}
