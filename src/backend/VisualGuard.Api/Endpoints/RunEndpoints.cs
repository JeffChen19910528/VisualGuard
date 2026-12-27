using VisualGuard.Api.Data;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public record RunInput(List<int>? RouteIds, List<string>? Browsers, List<ViewportDef>? Viewports);

public static class RunEndpoints
{
    public static void MapRuns(this IEndpointRouteBuilder api)
    {
        api.MapPost("/projects/{id:int}/discover", async (int id, AppDb db, RunService runs) =>
            await db.Projects.FindAsync(id) is { } p ? Results.Accepted(value: await runs.CreateAsync(p, "Discovery", null, null, null)) : Results.NotFound());
        api.MapPost("/projects/{id:int}/runs", async (int id, RunInput input, AppDb db, RunService runs) =>
            await db.Projects.FindAsync(id) is { } p ? Results.Accepted(value: await runs.CreateAsync(p, "Test", input.RouteIds, input.Browsers, input.Viewports)) : Results.NotFound());
        api.MapPost("/runs/{id:int}/cancel", async (int id, AppDb db, RunService runs) =>
        {
            var run = await db.TestRuns.FindAsync(id);
            if (run is null) return Results.NotFound();
            return await runs.CancelAsync(run) ? Results.Accepted() : Results.Conflict(new { error = "測試已結束" });
        });

        api.MapGet("/runs", async (RunQueries queries, int? projectId) => await queries.ListAsync(projectId));
        api.MapGet("/runs/{id:int}", async (int id, RunQueries queries) => Found(await queries.DetailAsync(id)));
        api.MapGet("/runs/{id:int}/cases", async (int id, RunQueries queries) => await queries.CasesAsync(id));
        api.MapGet("/cases/{id:int}", async (int id, RunQueries queries) => Found(await queries.CaseAsync(id)));
        api.MapGet("/runs/compare", async (int a, int b, RunQueries queries) => Found(await queries.CompareAsync(a, b)));
    }

    private static IResult Found(object? value) => value is null ? Results.NotFound() : Results.Ok(value);
}
