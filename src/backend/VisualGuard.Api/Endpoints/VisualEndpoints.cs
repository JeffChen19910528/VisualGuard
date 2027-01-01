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
        api.MapGet("/baselines", async (VisualQueries visual, int? projectId) => await visual.BaselinesAsync(projectId));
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
        api.MapGet("/visual-diffs", async (VisualQueries visual, int? projectId) => await visual.DiffsAsync(projectId));
        api.MapPost("/compare", async (CompareInput input, CaptureComparer comparer, CancellationToken cancel) => Results.Ok(await comparer.CompareAsync(input, cancel)));
    }
}
