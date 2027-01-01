using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public record Rect(int X, int Y, int Width, int Height);
public record BaselineInput(bool? Active, List<Rect>? Rects);

/// <summary>Approved reference images: versioning, activation and ignore regions.</summary>
public class BaselineService(AppDb db, Storage storage)
{
    public async Task<Baseline> ApproveAsync(TestCase testCase) =>
        (await ApproveManyAsync([testCase])).FirstOrDefault() ?? throw new ValidationException("只有成功載入且有截圖的案例可以設為 Baseline");

    /// <summary>Approves every usable case of a run; existing versions are read once for the whole batch.</summary>
    public async Task<int> ApproveRunAsync(int runId) =>
        (await ApproveManyAsync(await db.TestCases.Where(c => c.TestRunId == runId).ToListAsync())).Count;

    private async Task<List<Baseline>> ApproveManyAsync(List<TestCase> cases)
    {
        var approved = new List<Baseline>();
        var usable = cases.Where(c => c.Status == "Completed" && c.Screenshot is not null && File.Exists(storage.Resolve(c.Screenshot))).ToList();
        if (usable.Count == 0) return approved;
        var projectId = (await db.TestRuns.FindAsync(usable[0].TestRunId))!.ProjectId;
        var versions = (await db.Baselines.Where(b => b.ProjectId == projectId).ToListAsync())
            .GroupBy(b => (b.Route, b.Browser, b.Viewport)).ToDictionary(g => g.Key, g => g.OrderByDescending(b => b.Version).ToList());
        // One save for the whole batch: saving per case makes change detection quadratic in the run's size.
        // It still happens when a copy fails, so the cases approved before it are kept.
        try
        {
            foreach (var testCase in usable)
            {
                var key = (testCase.Route, testCase.Browser, testCase.Viewport);
                if (!versions.TryGetValue(key, out var existing)) versions[key] = existing = [];
                var relative = $"p{projectId}/{Guid.NewGuid():N}.png";
                var target = PathGuard.Combine(storage.Root("baselines"), relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                File.Copy(storage.Resolve(testCase.Screenshot!), target);
                var previous = existing.FirstOrDefault();
                foreach (var old in existing) old.Active = false;
                var baseline = new Baseline
                {
                    ProjectId = projectId,
                    Route = testCase.Route,
                    Browser = testCase.Browser,
                    Viewport = testCase.Viewport,
                    Version = (previous?.Version ?? 0) + 1,
                    Path = $"baselines/{relative}",
                    SourceTestCaseId = testCase.Id,
                    RectsJson = previous?.RectsJson ?? "[]",
                };
                db.Baselines.Add(baseline);
                existing.Insert(0, baseline);
                approved.Add(baseline);
            }
        }
        finally
        {
            await db.SaveChangesAsync();
        }
        return approved;
    }

    public async Task UpdateAsync(Baseline baseline, BaselineInput input)
    {
        if (input.Active == true)
        {
            await db.Baselines.Where(b => b.ProjectId == baseline.ProjectId && b.Route == baseline.Route && b.Browser == baseline.Browser && b.Viewport == baseline.Viewport && b.Id != baseline.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(b => b.Active, false));
            baseline.Active = true;
        }
        else if (input.Active == false) baseline.Active = false;
        if (input.Rects is not null)
        {
            if (input.Rects.Count > 50 || input.Rects.Any(r => r.X < 0 || r.Y < 0 || r.Width <= 0 || r.Height <= 0)) throw new ValidationException("忽略區域不合法");
            baseline.RectsJson = JsonSerializer.Serialize(input.Rects, Json.Options);
        }
        await db.SaveChangesAsync();
    }

    public async Task DeleteAsync(Baseline baseline)
    {
        db.Baselines.Remove(baseline);
        await db.SaveChangesAsync();
        storage.Delete(baseline.Path);
    }
}
