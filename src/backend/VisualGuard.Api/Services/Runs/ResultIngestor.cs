using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

/// <summary>Persists what the worker reports for one run.</summary>
public class ResultIngestor
{
    private readonly AppDb _db;
    private readonly Storage _storage;
    private readonly TestRun _run;
    private readonly Dictionary<string, Rule> _rules;
    private readonly Dictionary<(string, string, string), int> _baselineIds;

    private ResultIngestor(AppDb db, Storage storage, TestRun run, Dictionary<string, Rule> rules, Dictionary<(string, string, string), int> baselineIds) =>
        (_db, _storage, _run, _rules, _baselineIds) = (db, storage, run, rules, baselineIds);

    public static async Task<ResultIngestor> CreateAsync(AppDb db, Storage storage, TestRun run, IEnumerable<Baseline> baselines)
    {
        var rules = await db.Rules.AsNoTracking().ToDictionaryAsync(r => r.Id);
        var baselineIds = baselines.DistinctBy(b => (b.Route, b.Browser, b.Viewport)).ToDictionary(b => (b.Route, b.Browser, b.Viewport), b => b.Id);
        return new ResultIngestor(db, storage, run, rules, baselineIds);
    }

    public async Task AddRouteAsync(WorkerRoute found)
    {
        var route = await _db.Routes.FirstOrDefaultAsync(r => r.ProjectId == _run.ProjectId && r.Path == found.Route);
        if (route is null) _db.Routes.Add(route = new SiteRoute { ProjectId = _run.ProjectId, Path = found.Route, Source = "Crawl" });
        route.Title = found.Title ?? "";
        route.HttpStatus = found.HttpStatus;
        route.LoadStatus = found.Ok ? "Ok" : "Failed";
        route.Error = found.Error;
        route.LastSeenAt = DateTime.UtcNow;
        await SaveAndReleaseAsync();
    }

    /// <summary>Returns false when the case could not be fully executed.</summary>
    public async Task<bool> AddCaseAsync(WorkerCase result)
    {
        var testCase = ToTestCase(result);
        _db.TestCases.Add(testCase);
        await _db.SaveChangesAsync();
        await UpdateRouteAsync(testCase);
        if (result.Visual is { } visual) AddVisualDiff(testCase, visual);
        await RecordFindingsAsync(testCase, result.Findings);
        await SaveAndReleaseAsync();
        return testCase.Status == "Completed";
    }

    /// <summary>Forgets saved rows so change detection stays proportional to one case, not to the whole run.</summary>
    private async Task SaveAndReleaseAsync()
    {
        await _db.SaveChangesAsync();
        foreach (var entry in _db.ChangeTracker.Entries().ToList())
            if (entry.Entity is TestCase or TestResult or VisualDiff or Issue or IssueOccurrence or SiteRoute) entry.State = EntityState.Detached;
    }

    private TestCase ToTestCase(WorkerCase c) => new()
    {
        TestRunId = _run.Id,
        Route = c.Route,
        Url = c.Url,
        Browser = c.Browser,
        BrowserVersion = c.BrowserVersion ?? "",
        Viewport = c.Viewport.Name,
        Width = c.Viewport.Width,
        Height = c.Viewport.Height,
        Dpr = c.Viewport.Dpr <= 0 ? 1 : c.Viewport.Dpr,
        Status = c.Status,
        Error = c.Error,
        Title = c.Title ?? "",
        Notes = c.Notes ?? [],
        Screenshot = _storage.ToStored(c.Screenshot),
        StartedAt = c.StartedAt?.ToUniversalTime() ?? DateTime.UtcNow,
        FinishedAt = c.FinishedAt?.ToUniversalTime() ?? DateTime.UtcNow,
        Results = c.Checks.Select(x => new TestResult { RuleId = x.RuleId, Outcome = x.Outcome, Note = x.Note }).ToList(),
    };

    private async Task UpdateRouteAsync(TestCase testCase)
    {
        if (testCase.Status is not ("Completed" or "LoadFailed")) return;
        var route = await _db.Routes.FirstOrDefaultAsync(r => r.ProjectId == _run.ProjectId && r.Path == testCase.Route);
        if (route is null) return;
        route.LoadStatus = testCase.Status == "Completed" ? "Ok" : "Failed";
        route.Error = testCase.Error; route.LastSeenAt = DateTime.UtcNow;
        if (testCase.Title.Length > 0) route.Title = testCase.Title;
    }

    private void AddVisualDiff(TestCase testCase, WorkerVisual visual) => _db.VisualDiffs.Add(new VisualDiff
    {
        TestCaseId = testCase.Id,
        Status = visual.Status,
        BaselineId = _baselineIds.TryGetValue((testCase.Route, testCase.Browser, testCase.Viewport), out var id) ? id : null,
        DiffPixels = visual.DiffPixels,
        DiffRatio = visual.DiffRatio,
        DiffPath = _storage.ToStored(visual.DiffPath),
        RegionsJson = visual.Regions?.GetRawText() ?? "[]",
    });

    private async Task RecordFindingsAsync(TestCase testCase, List<WorkerFinding> findings)
    {
        var known = findings.Where(f => _rules.ContainsKey(f.RuleId)).Select(f =>
        {
            var rule = _rules[f.RuleId];
            var selector = f.Selector ?? "";
            var message = f.Message ?? rule.Name;
            var measurements = f.Measurements?.GetRawText() ?? "{}";
            var fingerprint = IssueFingerprint.Of(f.RuleId, testCase.Route, testCase.Browser, testCase.Viewport, selector,
                IssueFingerprint.Discriminator(f.RuleId, selector, message, measurements));
            return (Finding: f, Rule: rule, Selector: selector, Message: message, Measurements: measurements, Fingerprint: fingerprint);
        }).ToList();
        if (known.Count == 0) return;

        var ledger = await IssueLedger.OpenAsync(_db, _run.ProjectId, known.Select(k => k.Fingerprint));
        var occurrences = new List<(Issue Issue, IssueOccurrence Occurrence)>(known.Count);
        foreach (var (finding, rule, selector, message, measurements, fingerprint) in known)
        {
            var issue = ledger.Observe(fingerprint, _run.Id);
            var seenThisRun = issue.LastRunId == _run.Id;
            issue.RuleId = rule.Id; issue.Title = rule.Name; issue.Category = rule.Category; issue.Source = finding.Source ?? rule.Source;
            // A severity the user changed wins over the detector's own estimate.
            issue.Severity = rule.Severity != rule.DefaultSeverity ? rule.Severity : finding.Severity ?? rule.Severity;
            issue.Confidence = finding.Confidence ?? "Medium";
            issue.ConfidenceReason = finding.ConfidenceReason ?? "";
            issue.Route = testCase.Route; issue.Url = testCase.Url; issue.Browser = testCase.Browser; issue.Viewport = testCase.Viewport;
            issue.Width = testCase.Width; issue.Height = testCase.Height; issue.Dpr = testCase.Dpr;
            issue.Selector = selector; issue.Description = message; issue.MeasurementsJson = measurements;
            issue.Screenshot = _storage.ToStored(finding.Screenshot) ?? testCase.Screenshot;
            issue.LastSeen = DateTime.UtcNow; issue.LastRunId = _run.Id;
            if (!seenThisRun) issue.OccurrenceCount++;
            occurrences.Add((issue, new IssueOccurrence { TestRunId = _run.Id, TestCaseId = testCase.Id, SeenAt = DateTime.UtcNow, Message = message, MeasurementsJson = measurements, Screenshot = issue.Screenshot }));
        }
        await _db.SaveChangesAsync(); // assigns ids to new issues
        foreach (var (issue, occurrence) in occurrences)
        {
            occurrence.IssueId = issue.Id;
            _db.IssueOccurrences.Add(occurrence);
        }
    }
}
