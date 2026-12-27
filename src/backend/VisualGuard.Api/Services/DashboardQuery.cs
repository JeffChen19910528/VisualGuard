using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;

namespace VisualGuard.Api.Services;

public class DashboardQuery(AppDb db)
{
    public async Task<object> GetAsync()
    {
        var open = await db.Issues.Where(i => Vocabulary.OpenIssueStatuses.Contains(i.Status))
            .GroupBy(i => new { i.ProjectId, i.Severity }).Select(g => new { g.Key.ProjectId, g.Key.Severity, Count = g.Count() }).ToListAsync();
        var openBySeverity = open.GroupBy(o => o.Severity).ToDictionary(g => g.Key, g => g.Sum(o => o.Count));
        var openByProject = open.ToDictionary(o => (o.ProjectId, o.Severity), o => o.Count);

        var testRuns = db.TestRuns.Where(r => r.Kind == "Test");
        var recent = await testRuns.AsNoTracking().OrderByDescending(r => r.Id).Take(10).ToListAsync();
        var trendRuns = await testRuns.Where(r => r.FinishedAt != null).OrderByDescending(r => r.Id).Take(20).Select(r => new { r.Id, r.ProjectId, r.CreatedAt }).ToListAsync();
        var occurrences = await IssueCounts.PerRunAsync(db, trendRuns.Select(r => r.Id).ToList());
        var allCases = await RunQueries.SummariesAsync(db.TestCases.Where(c => testRuns.Any(r => r.Id == c.TestRunId)));
        var checks = await db.TestResults.GroupBy(r => r.Outcome).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var projects = await db.Projects.AsNoTracking().ToListAsync();
        var names = projects.ToDictionary(p => p.Id, p => p.Name);
        return new
        {
            projects = projects.Count,
            runs = await testRuns.CountAsync(),
            casesPassed = allCases.Values.Sum(s => s.Passed),
            casesFailed = allCases.Values.Sum(s => s.Failed),
            casesNotCompleted = allCases.Values.Sum(s => s.NotCompleted),
            checks,
            issues = await db.Issues.CountAsync(),
            openIssues = open.Sum(o => o.Count),
            bySeverity = Vocabulary.Severities.ToDictionary(s => s, s => openBySeverity.GetValueOrDefault(s)),
            recentRuns = recent.Select(r => new { r.Id, r.ProjectId, projectName = names.GetValueOrDefault(r.ProjectId), r.Status, r.CreatedAt }),
            trend = trendRuns.OrderBy(r => r.Id).Select(r => new { runId = r.Id, projectName = names.GetValueOrDefault(r.ProjectId), r.CreatedAt, issues = occurrences.GetValueOrDefault(r.Id) }),
            projectQuality = projects.Select(p => new { p.Id, p.Name, open = Vocabulary.Severities.ToDictionary(s => s, s => openByProject.GetValueOrDefault((p.Id, s))) }),
            recentIssues = await db.Issues.AsNoTracking().OrderByDescending(i => i.FirstSeen).Take(10).ToListAsync(),
        };
    }
}
