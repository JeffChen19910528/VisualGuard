using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

public static class IssueCounts
{
    /// <summary>Distinct issues seen in each of the given runs, in one grouped query.</summary>
    public static Task<Dictionary<int, int>> PerRunAsync(AppDb db, IReadOnlyCollection<int> runIds) =>
        db.IssueOccurrences.Where(o => o.TestRunId != null && runIds.Contains(o.TestRunId.Value))
            .Select(o => new { RunId = o.TestRunId!.Value, o.IssueId }).Distinct()
            .GroupBy(o => o.RunId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
}
