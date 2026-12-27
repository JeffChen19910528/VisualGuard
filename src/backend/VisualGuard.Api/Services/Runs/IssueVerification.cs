using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Re-tests one issue and draws the conclusion once that run ends.</summary>
public class IssueVerification(AppDb db, RunService runs)
{
    private const int FindingsPerRuleCap = 25;

    public async Task<TestRun> StartAsync(Issue issue)
    {
        if (issue.Source == Vocabulary.StaticScanSource) throw new ValidationException("靜態掃描問題請重新掃描專案");
        var project = await db.Projects.FindAsync(issue.ProjectId);
        var configured = (await SettingsStore.LoadAsync(db)).Viewports;
        var viewports = new List<ViewportDef>
        {
            configured.FirstOrDefault(v => v.Name == issue.Viewport && v.Width == issue.Width && v.Height == issue.Height)
                ?? new ViewportDef(issue.Viewport, issue.Width, issue.Height, issue.Dpr, issue.Width < 1024),
        };
        // Cross-viewport rules need the widest configured viewport as a reference.
        if (issue.RuleId == "VG-RSP-001")
        {
            var widest = configured.OrderByDescending(v => v.Width).First();
            if (widest.Name != issue.Viewport) viewports.Add(widest);
        }
        return await runs.CreateAsync(project!, "Test", null, [issue.Browser], viewports, (issue.Route, issue.Id));
    }

    /// <summary>An issue is only marked fixed when its rule was actually evaluated again.</summary>
    public async Task ConcludeAsync(TestRun run, int issueId)
    {
        var issue = await db.Issues.FindAsync(issueId);
        if (issue is null) return;
        var testCase = await db.TestCases.AsNoTracking().Include(c => c.Results)
            .FirstOrDefaultAsync(c => c.TestRunId == run.Id && c.Route == issue.Route && c.Browser == issue.Browser && c.Viewport == issue.Viewport);
        var result = testCase?.Results.FirstOrDefault(r => r.RuleId == issue.RuleId);
        if (issue.LastRunId == run.Id) issue.VerificationNote = $"測試 #{run.Id}：問題仍然存在";
        else if (result?.Outcome == "Passed" || (result?.Outcome == "Failed" &&
                 await db.IssueOccurrences.CountAsync(o => o.TestCaseId == testCase!.Id && db.Issues.Any(i => i.Id == o.IssueId && i.RuleId == issue.RuleId)) < FindingsPerRuleCap))
        {
            issue.Status = "Fixed";
            issue.VerificationNote = $"測試 #{run.Id}：已重新執行 {issue.RuleId}，未再發現此問題";
        }
        else issue.VerificationNote = result?.Note is { } note
            ? $"測試 #{run.Id}：無法驗證（{result.Outcome}：{note}）"
            : $"測試 #{run.Id}：無法驗證（{result?.Outcome ?? "未執行"}）";
    }

    public async Task AbandonAsync(TestRun run, int issueId)
    {
        if (await db.Issues.FindAsync(issueId) is { } issue) issue.VerificationNote = $"無法驗證：測試 #{run.Id} 未完成";
    }
}
