using System.Text.Json;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public record CompareInput(string Before, string After, double? Threshold, List<Rect>? Rects);

/// <summary>Compares any two stored captures ("baseline:ID" or "case:ID"), e.g. two baseline versions.</summary>
public class CaptureComparer(AppDb db, Storage storage, IBrowserWorker worker)
{
    public async Task<object> CompareAsync(CompareInput input, CancellationToken cancel)
    {
        var folder = Path.Combine(storage.Root("screenshots"), "compare");
        Directory.CreateDirectory(folder);
        var output = Path.Combine(folder, $"{Guid.NewGuid():N}.png");
        JsonElement result = default;
        await worker.RunAsync(new
        {
            type = "diff",
            outDir = folder,
            tolerance = new { pixelThreshold = Math.Clamp(input.Threshold ?? 0.1, 0, 1), maxDiffRatio = 0 },
            diff = new { before = await ResolveAsync(input.Before), after = await ResolveAsync(input.After), @out = output, rects = input.Rects ?? [] },
        }, e => { result = e; return Task.CompletedTask; }, TimeSpan.FromMinutes(2), cancel);
        return new
        {
            diffPath = storage.ToStored(output),
            diffPixels = result.GetProperty("diffPixels").GetInt32(),
            diffRatio = result.GetProperty("diffRatio").GetDouble(),
            regions = result.GetProperty("regions"),
        };
    }

    private async Task<string> ResolveAsync(string reference)
    {
        var parts = (reference ?? "").Split(':');
        if (parts.Length == 2 && int.TryParse(parts[1], out var id))
        {
            var stored = parts[0] == "baseline" ? (await db.Baselines.FindAsync(id))?.Path : parts[0] == "case" ? (await db.TestCases.FindAsync(id))?.Screenshot : null;
            if (stored is not null && File.Exists(storage.Resolve(stored))) return storage.Resolve(stored);
        }
        throw new ValidationException("找不到要比較的截圖");
    }
}
