using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

/// <summary>
/// The known issues for one batch of observations, fetched with a single query and looked up in O(1).
/// Both the source scanner and browser results record issues through this.
/// </summary>
public class IssueLedger
{
    private readonly AppDb _db;
    private readonly int _projectId;
    private readonly Dictionary<string, Issue> _byFingerprint;

    private IssueLedger(AppDb db, int projectId, Dictionary<string, Issue> known) => (_db, _projectId, _byFingerprint) = (db, projectId, known);

    public static async Task<IssueLedger> OpenAsync(AppDb db, int projectId, IEnumerable<string> fingerprints)
    {
        var wanted = fingerprints.Distinct().ToList();
        var known = await db.Issues.Where(i => i.ProjectId == projectId && wanted.Contains(i.Fingerprint)).ToDictionaryAsync(i => i.Fingerprint);
        return new IssueLedger(db, projectId, known);
    }

    /// <summary>Returns the tracked issue for a finding, creating it or reopening a fixed one.</summary>
    public Issue Observe(string fingerprint, int? runId = null)
    {
        if (!_byFingerprint.TryGetValue(fingerprint, out var issue))
        {
            issue = new Issue { ProjectId = _projectId, Fingerprint = fingerprint, FirstSeen = DateTime.UtcNow, FirstRunId = runId };
            _db.Issues.Add(issue);
            _byFingerprint[fingerprint] = issue;
        }
        else if (issue.Status == "Fixed") issue.Status = "Reopened";
        return issue;
    }
}
