using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public static class VisualEndpoints
{
    public static void MapVisual(this IEndpointRouteBuilder api)
    {
        api.MapPost("/cases/{id:int}/baseline", async (int id, AppDb db, BaselineService baselines) =>
            await db.TestCases.FindAsync(id) is { } testCase ? Results.Ok(await baselines.ApproveAsync(testCase)) : Results.NotFound());
        api.MapPost("/runs/{id:int}/baselines", async (int id, BaselineService baselines) => Results.Ok(new { approved = await baselines.ApproveRunAsync(id) }));
        api.MapGet("/baselines", async (AppDb db, int? projectId) =>
        {
            var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
            return (await db.Baselines.AsNoTracking().Where(b => projectId == null || b.ProjectId == projectId).OrderByDescending(b => b.Id).Take(2000).ToListAsync())
                .Select(b => new { baseline = b, projectName = names.GetValueOrDefault(b.ProjectId, "") });
        });
        api.MapPut("/baselines/{id:int}", async (int id, BaselineInput input, AppDb db, BaselineService baselines) =>
        {
            var baseline = await db.Baselines.FindAsync(id);
            if (baseline is null) return Results.NotFound();
            await baselines.UpdateAsync(baseline, input);
            return Results.Ok(baseline);
        });
        api.MapDelete("/baselines/{id:int}", async (int id, AppDb db, BaselineService baselines) =>
        {
            var baseline = await db.Baselines.FindAsync(id);
            if (baseline is null) return Results.NotFound();
            await baselines.DeleteAsync(baseline);
            return Results.NoContent();
        });
        api.MapGet("/visual-diffs", async (AppDb db, int? projectId) =>
        {
            var rows = await (from d in db.VisualDiffs
                              join c in db.TestCases on d.TestCaseId equals c.Id
                              join r in db.TestRuns on c.TestRunId equals r.Id
                              join p in db.Projects on r.ProjectId equals p.Id
                              where (projectId == null || r.ProjectId == projectId) && d.Status != "NoBaseline"
                              orderby d.Id descending
                              select new { diff = d, runId = r.Id, projectId = p.Id, projectName = p.Name, c.Route, c.Browser, c.Viewport, c.Screenshot, c.FinishedAt }).Take(1000).ToListAsync();
            var ids = rows.Select(x => x.diff.BaselineId).ToList();
            var baselines = await db.Baselines.Where(b => ids.Contains(b.Id)).ToDictionaryAsync(b => b.Id, b => b.Path);
            return rows.Select(x => new { x.diff, x.runId, x.projectId, x.projectName, x.Route, x.Browser, x.Viewport, x.Screenshot, x.FinishedAt, baselinePath = x.diff.BaselineId is { } b ? baselines.GetValueOrDefault(b) : null });
        });
        api.MapPost("/compare", async (CompareInput input, CaptureComparer comparer, CancellationToken cancel) => Results.Ok(await comparer.CompareAsync(input, cancel)));
    }
}
