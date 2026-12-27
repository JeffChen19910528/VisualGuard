using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Runs the read-only source scanner and records what it found.</summary>
public class ScanService(AppDb db, Storage storage)
{
    public async Task<ProjectScan> ScanAsync(Project project)
    {
        if (project.SourceType != "Folder") throw new ValidationException("只有本機資料夾的網頁專案可以掃描原始碼");
        var scan = new ProjectScan { ProjectId = project.Id, StartedAt = DateTime.UtcNow };
        try
        {
            var root = PathGuard.Directory(project.RootPath, true, storage.DataDir);
            var result = await Task.Run(() => Scanner.Scan(root));
            scan.Framework = result.Framework; scan.FileCount = result.FileCount;
            scan.SummaryJson = JsonSerializer.Serialize(result, Json.Options);
            await AddRoutesAsync(project, result);
            await RecordFindingsAsync(project, result);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ValidationException)
        {
            scan.Status = "Failed"; scan.Error = e.Message;
        }
        scan.FinishedAt = DateTime.UtcNow;
        db.ProjectScans.Add(scan);
        await db.SaveChangesAsync();
        return scan;
    }

    private async Task AddRoutesAsync(Project project, ScanResult result)
    {
        var existing = (await db.Routes.Where(r => r.ProjectId == project.Id).Select(r => r.Path).ToListAsync()).ToHashSet();
        foreach (var route in result.Routes.Where(r => !existing.Contains(r.Path) && !r.Path.Contains('|')))
            db.Routes.Add(new SiteRoute { ProjectId = project.Id, Path = route.Path, Source = route.Source, Dynamic = route.Dynamic, Enabled = !route.Dynamic });
        if (project.ServeSubdir.Length == 0 && result.SuggestedServeSubdir.Length > 0) project.ServeSubdir = result.SuggestedServeSubdir;
    }

    private async Task RecordFindingsAsync(Project project, ScanResult result)
    {
        var rules = await db.Rules.Where(r => r.Enabled).ToDictionaryAsync(r => r.Id);
        var findings = result.Findings.Where(f => rules.ContainsKey(f.RuleId))
            .Select(f => (Finding: f, Fingerprint: IssueFingerprint.Of(f.RuleId, f.File, "-", "-", f.Line.ToString(), ""))).ToList();
        var ledger = await IssueLedger.OpenAsync(db, project.Id, findings.Select(f => f.Fingerprint));
        foreach (var (finding, fingerprint) in findings)
        {
            var rule = rules[finding.RuleId];
            var issue = ledger.Observe(fingerprint);
            issue.RuleId = rule.Id; issue.Title = rule.Name; issue.Category = rule.Category; issue.Severity = rule.Severity; issue.Source = Vocabulary.StaticScanSource;
            issue.Confidence = "Low"; issue.ConfidenceReason = "僅依原始碼文字判斷，未在瀏覽器中驗證"; issue.Route = finding.File;
            issue.Browser = "-"; issue.Viewport = "-"; issue.Selector = $"{finding.File}:{finding.Line}"; issue.Description = finding.Message;
            issue.LastSeen = DateTime.UtcNow; issue.OccurrenceCount++;
        }

        // Only a complete scan can show that a static finding is gone, and only for rules that ran.
        if (result.Truncated || result.Warnings.Any(w => w.StartsWith("無法讀取"))) return;
        var found = findings.Select(f => f.Fingerprint).ToHashSet();
        var ran = rules.Keys.ToList();
        var open = await db.Issues.Where(i => i.ProjectId == project.Id && i.Source == Vocabulary.StaticScanSource && ran.Contains(i.RuleId)
                                               && Vocabulary.OpenIssueStatuses.Contains(i.Status)).ToListAsync();
        foreach (var issue in open.Where(i => !found.Contains(i.Fingerprint))) { issue.Status = "Fixed"; issue.VerificationNote = "重新掃描原始碼後未再發現"; }
    }
}
