using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public record IssueInput(string? Status, string? Note);

public static class IssueEndpoints
{
    public static void MapIssues(this IEndpointRouteBuilder api)
    {
        api.MapGet("/issues", async (AppDb db, int? projectId, int? runId) =>
        {
            var query = db.Issues.AsNoTracking().Where(i => projectId == null || i.ProjectId == projectId);
            if (runId is not null) query = query.Where(i => db.IssueOccurrences.Any(o => o.IssueId == i.Id && o.TestRunId == runId));
            var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
            return (await query.OrderByDescending(i => i.LastSeen).Take(5000).ToListAsync()).Select(i => new { issue = i, projectName = names.GetValueOrDefault(i.ProjectId, "") });
        });
        api.MapGet("/issues/{id:int}", async (int id, AppDb db) =>
        {
            var issue = await db.Issues.FindAsync(id);
            if (issue is null) return Results.NotFound();
            return Results.Ok(new
            {
                issue,
                projectName = (await db.Projects.FindAsync(issue.ProjectId))?.Name,
                rule = await db.Rules.FindAsync(issue.RuleId),
                occurrences = await db.IssueOccurrences.Where(o => o.IssueId == id).OrderByDescending(o => o.Id).Take(50).ToListAsync(),
            });
        });
        api.MapPut("/issues/{id:int}", async (int id, IssueInput input, AppDb db) =>
        {
            var issue = await db.Issues.FindAsync(id);
            if (issue is null) return Results.NotFound();
            if (input.Status is not null)
            {
                if (!Vocabulary.IssueStatuses.Contains(input.Status)) throw new ValidationException("未知的狀態");
                issue.Status = input.Status;
            }
            if (input.Note is not null) issue.Note = input.Note.Length > 2000 ? input.Note[..2000] : input.Note;
            await db.SaveChangesAsync();
            return Results.Ok(issue);
        });
        api.MapPost("/issues/{id:int}/verify", async (int id, AppDb db, IssueVerification verification) =>
            await db.Issues.FindAsync(id) is { } issue ? Results.Accepted(value: await verification.StartAsync(issue)) : Results.NotFound());
    }
}
