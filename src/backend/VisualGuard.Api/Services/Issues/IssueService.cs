using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public record IssueInput(string? Status, string? Note);

/// <summary>Reading and triaging tracked issues.</summary>
public class IssueService(AppDb db)
{
    private const int MaxListed = 5000, MaxOccurrences = 50, MaxNoteLength = 2000;

    public async Task<IEnumerable<object>> ListAsync(int? projectId, int? runId)
    {
        var query = db.Issues.AsNoTracking().Where(i => projectId == null || i.ProjectId == projectId);
        if (runId is not null) query = query.Where(i => db.IssueOccurrences.Any(o => o.IssueId == i.Id && o.TestRunId == runId));
        var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
        var issues = await query.OrderByDescending(i => i.LastSeen).Take(MaxListed).ToListAsync();
        return issues.Select(i => new { issue = i, projectName = names.GetValueOrDefault(i.ProjectId, "") });
    }

    public async Task<object?> DetailAsync(int id)
    {
        var issue = await db.Issues.FindAsync(id);
        if (issue is null) return null;
        return new
        {
            issue,
            projectName = (await db.Projects.FindAsync(issue.ProjectId))?.Name,
            rule = await db.Rules.FindAsync(issue.RuleId),
            occurrences = await db.IssueOccurrences.Where(o => o.IssueId == id).OrderByDescending(o => o.Id).Take(MaxOccurrences).ToListAsync(),
        };
    }

    public async Task UpdateAsync(Issue issue, IssueInput input)
    {
        if (input.Status is not null)
        {
            if (!Vocabulary.IssueStatuses.Contains(input.Status)) throw new ValidationException("未知的狀態");
            issue.Status = input.Status;
        }
        if (input.Note is not null) issue.Note = input.Note.Length > MaxNoteLength ? input.Note[..MaxNoteLength] : input.Note;
        await db.SaveChangesAsync();
    }
}
