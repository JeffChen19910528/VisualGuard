using VisualGuard.Api.Data;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public static class IssueEndpoints
{
    public static void MapIssues(this IEndpointRouteBuilder api)
    {
        api.MapGet("/issues", async (IssueService issues, int? projectId, int? runId) => await issues.ListAsync(projectId, runId));
        api.MapGet("/issues/{id:int}", async (int id, IssueService issues) =>
            await issues.DetailAsync(id) is { } detail ? Results.Ok(detail) : Results.NotFound());
        api.MapPut("/issues/{id:int}", async (int id, IssueInput input, AppDb db, IssueService issues) =>
        {
            var issue = await db.Issues.FindAsync(id);
            if (issue is null) return Results.NotFound();
            await issues.UpdateAsync(issue, input);
            return Results.Ok(issue);
        });
        api.MapPost("/issues/{id:int}/verify", async (int id, AppDb db, IssueVerification verification) =>
            await db.Issues.FindAsync(id) is { } issue ? Results.Accepted(value: await verification.StartAsync(issue)) : Results.NotFound());
    }
}
