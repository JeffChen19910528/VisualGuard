using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public class CaseSummary
{
    public int Total { get; set; }
    public int Passed { get; set; }
    public int Failed { get; set; }
    public int NotCompleted { get; set; }
}

/// <summary>Read models for runs, their cases and comparisons between them.</summary>
public class RunQueries(AppDb db)
{
    public async Task<IEnumerable<object>> ListAsync(int? projectId)
    {
        var runs = await db.TestRuns.AsNoTracking().Where(r => projectId == null || r.ProjectId == projectId).OrderByDescending(r => r.Id).Take(500).ToListAsync();
        var ids = runs.Select(r => r.Id).ToList();
        var summaries = await SummariesAsync(db.TestCases.Where(c => ids.Contains(c.TestRunId)));
        var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
        return runs.Select(r => new { run = r, projectName = names.GetValueOrDefault(r.ProjectId, ""), summary = summaries.GetValueOrDefault(r.Id) ?? new CaseSummary() });
    }

    public async Task<object?> DetailAsync(int id)
    {
        var run = await db.TestRuns.FindAsync(id);
        if (run is null) return null;
        var checks = await (from c in db.TestCases
                            join r in db.TestResults on c.Id equals r.TestCaseId
                            where c.TestRunId == id
                            group r by r.Outcome into g
                            select new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        return new
        {
            run,
            projectName = (await db.Projects.FindAsync(run.ProjectId))?.Name,
            summary = (await SummariesAsync(db.TestCases.Where(c => c.TestRunId == id))).GetValueOrDefault(id) ?? new CaseSummary(),
            checks,
            issueCount = await db.IssueOccurrences.Where(o => o.TestRunId == id).Select(o => o.IssueId).Distinct().CountAsync(),
        };
    }

    public async Task<IEnumerable<object>> CasesAsync(int runId)
    {
        var cases = await db.TestCases.AsNoTracking().Where(c => c.TestRunId == runId).OrderBy(c => c.Id).ToListAsync();
        var ids = cases.Select(c => c.Id).ToList();
        var diffs = await db.VisualDiffs.AsNoTracking().Where(d => ids.Contains(d.TestCaseId)).ToDictionaryAsync(d => d.TestCaseId);
        var failed = await db.TestResults.Where(r => ids.Contains(r.TestCaseId) && r.Outcome == "Failed").GroupBy(r => r.TestCaseId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        return cases.Select(c => new { testCase = c, visual = diffs.GetValueOrDefault(c.Id), failedChecks = failed.GetValueOrDefault(c.Id) });
    }

    public async Task<object?> CaseAsync(int id)
    {
        var testCase = await db.TestCases.Include(c => c.Results).AsNoTracking().FirstOrDefaultAsync(c => c.Id == id);
        if (testCase is null) return null;
        var issues = await db.Issues.Where(i => db.IssueOccurrences.Any(o => o.IssueId == i.Id && o.TestCaseId == id)).ToListAsync();
        return new { testCase, visual = await db.VisualDiffs.FirstOrDefaultAsync(d => d.TestCaseId == id), issues };
    }

    public async Task<object?> CompareAsync(int a, int b)
    {
        var first = await db.TestRuns.FindAsync(a); var second = await db.TestRuns.FindAsync(b);
        if (first is null || second is null) return null;
        if (first.ProjectId != second.ProjectId) throw new ValidationException("只能比較同一專案的測試");
        var before = await SeenInAsync(a); var after = await SeenInAsync(b);
        var beforeIds = before.Select(i => i.Id).ToHashSet(); var afterIds = after.Select(i => i.Id).ToHashSet();
        // Absence only counts as resolved when the newer run evaluated the same rule on the same case.
        var evaluated = (await (from c in db.TestCases
                                join r in db.TestResults on c.Id equals r.TestCaseId
                                where c.TestRunId == b && (r.Outcome == "Passed" || r.Outcome == "Failed")
                                select new { c.Route, c.Browser, c.Viewport, r.RuleId }).ToListAsync())
            .Select(x => (x.Route, x.Browser, x.Viewport, x.RuleId)).ToHashSet();
        var gone = before.Where(i => !afterIds.Contains(i.Id)).ToList();
        return new
        {
            added = after.Where(i => !beforeIds.Contains(i.Id)),
            resolved = gone.Where(i => evaluated.Contains((i.Route, i.Browser, i.Viewport, i.RuleId))),
            notAssessed = gone.Where(i => !evaluated.Contains((i.Route, i.Browser, i.Viewport, i.RuleId))),
            persisting = after.Where(i => beforeIds.Contains(i.Id)),
        };
    }

    private Task<List<Issue>> SeenInAsync(int runId) =>
        db.Issues.AsNoTracking().Where(i => db.IssueOccurrences.Any(o => o.IssueId == i.Id && o.TestRunId == runId)).ToListAsync();

    /// <summary>
    /// Passed means the page loaded and no evaluated check failed; anything not executed is counted apart.
    /// The database does the counting, so no case rows are loaded.
    /// </summary>
    public static async Task<Dictionary<int, CaseSummary>> SummariesAsync(IQueryable<TestCase> cases)
    {
        var totals = await cases.GroupBy(c => new { c.TestRunId, c.Status }).Select(g => new { g.Key.TestRunId, g.Key.Status, Count = g.Count() }).ToListAsync();
        var failures = (await cases.Where(c => c.Results.Any(r => r.Outcome == "Failed"))
                .GroupBy(c => new { c.TestRunId, c.Status }).Select(g => new { g.Key.TestRunId, g.Key.Status, Count = g.Count() }).ToListAsync())
            .ToDictionary(x => (x.TestRunId, x.Status), x => x.Count);
        var summaries = new Dictionary<int, CaseSummary>();
        foreach (var row in totals)
        {
            if (!summaries.TryGetValue(row.TestRunId, out var summary)) summaries[row.TestRunId] = summary = new CaseSummary();
            var failed = failures.GetValueOrDefault((row.TestRunId, row.Status));
            summary.Total += row.Count;
            summary.Failed += failed;
            if (row.Status == "Completed") summary.Passed += row.Count - failed; else summary.NotCompleted += row.Count - failed;
        }
        return summaries;
    }
}
