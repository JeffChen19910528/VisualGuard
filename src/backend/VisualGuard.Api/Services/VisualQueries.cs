using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

/// <summary>Read models for baselines and visual comparison results.</summary>
public class VisualQueries(AppDb db)
{
    public async Task<IEnumerable<object>> BaselinesAsync(int? projectId)
    {
        var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
        var baselines = await db.Baselines.AsNoTracking().Where(b => projectId == null || b.ProjectId == projectId).OrderByDescending(b => b.Id).Take(2000).ToListAsync();
        return baselines.Select(b => new { baseline = b, projectName = names.GetValueOrDefault(b.ProjectId, "") });
    }

    public async Task<IEnumerable<object>> DiffsAsync(int? projectId)
    {
        var rows = await (from d in db.VisualDiffs
                          join c in db.TestCases on d.TestCaseId equals c.Id
                          join r in db.TestRuns on c.TestRunId equals r.Id
                          join p in db.Projects on r.ProjectId equals p.Id
                          where (projectId == null || r.ProjectId == projectId) && d.Status != "NoBaseline"
                          orderby d.Id descending
                          select new { diff = d, runId = r.Id, projectId = p.Id, projectName = p.Name, c.Route, c.Browser, c.Viewport, c.Screenshot, c.FinishedAt }).Take(1000).ToListAsync();
        var ids = rows.Select(x => x.diff.BaselineId).Distinct().ToList();
        var paths = await db.Baselines.Where(b => ids.Contains(b.Id)).ToDictionaryAsync(b => b.Id, b => b.Path);
        return rows.Select(x => new { x.diff, x.runId, x.projectId, x.projectName, x.Route, x.Browser, x.Viewport, x.Screenshot, x.FinishedAt, baselinePath = x.diff.BaselineId is { } b ? paths.GetValueOrDefault(b) : null });
    }
}
