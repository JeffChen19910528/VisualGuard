using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Localization;

namespace VisualGuard.Api.Services;

/// <summary>Collects a report's content from the database, independent of the output format.</summary>
public class ReportBuilder(AppDb db)
{
    private static readonly string[] Outcomes = ["Passed", "Failed", "NotAssessed", "Blocked", "Skipped"];

    private static string Time(DateTime? t) => t is null ? "" : t.Value.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss");

    /// <summary>The sections being filled; each report type picks the ones it needs.</summary>
    private sealed record Content(List<ReportTable> Tables, List<ReportImage> Images, List<string> Notes);

    public async Task<ReportDocument> BuildAsync(string type, Project project, TestRun? run)
    {
        var content = new Content([], [], []);
        var meta = Meta(project, run);
        var runIds = run is not null ? [run.Id] : await db.TestRuns.Where(r => r.ProjectId == project.Id && r.Kind == "Test").Select(r => r.Id).ToListAsync();

        if (type is "quality" or "run" or "accessibility") content.Tables.Add(await OutcomeTableAsync(runIds, accessibilityOnly: type == "accessibility"));
        if (type == "accessibility") content.Notes.Add("自動化檢查只能發現部分無障礙問題，不代表符合 WCAG。");

        if (type == "history") content.Tables.Add(await HistoryTableAsync(project, runIds));
        else
        {
            var issues = await IssuesAsync(type, project, run);
            if (type == "quality") content.Tables.Add(SeverityTable(issues));
            if (type is "run" or "visual") await AddCasesAsync(content, type, run!.Id);
            await AddIssuesAsync(content, type, issues);
        }

        if (content.Tables.All(t => t.Rows.Count == 0)) content.Notes.Add("目前沒有任何測試資料。");
        return new ReportDocument($"VisualGuard {Translator.T(Label(type))} — {project.Name}", meta, content.Tables, content.Images, content.Notes);
    }

    private static Dictionary<string, string> Meta(Project project, TestRun? run)
    {
        var meta = new Dictionary<string, string> { ["專案"] = project.Name, ["產生時間"] = Time(DateTime.UtcNow), ["工具版本"] = "VisualGuard 1.0.0" };
        if (run is not null) { meta["測試編號"] = run.Id.ToString(); meta["測試狀態"] = run.Status; meta["開始"] = Time(run.StartedAt); meta["結束"] = Time(run.FinishedAt); meta["環境"] = run.EnvironmentJson; meta["設定"] = run.ConfigJson; }
        return meta;
    }

    private async Task<List<Issue>> IssuesAsync(string type, Project project, TestRun? run)
    {
        var query = db.Issues.AsNoTracking().Where(i => i.ProjectId == project.Id);
        if (run is not null) query = query.Where(i => db.IssueOccurrences.Any(o => o.IssueId == i.Id && o.TestRunId == run.Id));
        if (type == "accessibility") query = query.Where(i => i.Category == "無障礙");
        if (type == "visual") query = query.Where(i => i.RuleId == "VG-VIS-001");
        return (await query.ToListAsync()).OrderBy(i => Array.IndexOf(Vocabulary.Severities, i.Severity)).ThenBy(i => i.Route).ToList();
    }

    private async Task<ReportTable> OutcomeTableAsync(List<int> runIds, bool accessibilityOnly)
    {
        var outcomes = await (from c in db.TestCases
                              join r in db.TestResults on c.Id equals r.TestCaseId
                              where runIds.Contains(c.TestRunId) && (!accessibilityOnly || r.RuleId.StartsWith("VG-A11Y"))
                              group r by new { r.RuleId, r.Outcome } into g
                              select new { g.Key.RuleId, g.Key.Outcome, Count = g.Count() }).ToListAsync();
        var names = await db.Rules.ToDictionaryAsync(r => r.Id, r => r.Name);
        return new ReportTable("檢查結果（未評估、受阻與略過不算通過）", ["規則", "名稱", "通過", "失敗", "未評估", "受阻", "略過"],
            outcomes.GroupBy(o => o.RuleId).OrderBy(g => g.Key).Select(g => new[] { g.Key, names.GetValueOrDefault(g.Key, "") }
                .Concat(Outcomes.Select(o => g.Where(x => x.Outcome == o).Sum(x => x.Count).ToString())).ToArray()).ToList());
    }

    private static ReportTable SeverityTable(List<Issue> issues) =>
        new("問題統計", ["嚴重程度", "全部", "未結案"], Vocabulary.Severities.Select(s => new[]
        {
            s, issues.Count(i => i.Severity == s).ToString(), issues.Count(i => i.Severity == s && Vocabulary.OpenIssueStatuses.Contains(i.Status)).ToString(),
        }).ToList());

    private async Task AddCasesAsync(Content content, string type, int runId)
    {
        var cases = await db.TestCases.AsNoTracking().Where(c => c.TestRunId == runId).OrderBy(c => c.Id).ToListAsync();
        var ids = cases.Select(c => c.Id).ToList();
        var diffs = await db.VisualDiffs.AsNoTracking().Where(d => ids.Contains(d.TestCaseId)).ToDictionaryAsync(d => d.TestCaseId);
        content.Tables.Add(new ReportTable("測試案例", ["路由", "瀏覽器", "解析度", "狀態", "視覺比對", "差異 %", "錯誤 / 備註"],
            cases.Select(c => new[] { c.Route, $"{c.Browser} {c.BrowserVersion}", $"{c.Viewport} {c.Width}×{c.Height}@{c.Dpr}", c.Status,
                diffs.GetValueOrDefault(c.Id)?.Status ?? "未比對", diffs.TryGetValue(c.Id, out var d) && d.Status != "NoBaseline" ? (d.DiffRatio * 100).ToString("0.###") : "",
                string.Join("；", new[] { c.Error }.Concat(c.Notes).Where(x => !string.IsNullOrEmpty(x))) }).ToList()));
        foreach (var c in cases)
        {
            if (type == "visual" && diffs.GetValueOrDefault(c.Id) is { Status: "Different", DiffPath: { } path }) content.Images.Add(new ReportImage($"差異：{c.Route} {c.Browser} {c.Viewport}", path));
            if (c.Screenshot is not null && (type == "run" || diffs.GetValueOrDefault(c.Id)?.Status == "Different")) content.Images.Add(new ReportImage($"{c.Route} {c.Browser} {c.Viewport}", c.Screenshot));
        }
    }

    private async Task<ReportTable> HistoryTableAsync(Project project, List<int> runIds)
    {
        var runs = await db.TestRuns.AsNoTracking().Where(r => r.ProjectId == project.Id && r.Kind == "Test").OrderByDescending(r => r.Id).ToListAsync();
        var caseCounts = await db.TestCases.Where(c => runIds.Contains(c.TestRunId))
            .GroupBy(c => c.TestRunId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var issueCounts = await IssueCounts.PerRunAsync(db, runIds);
        return new ReportTable("測試歷史", ["編號", "建立時間", "狀態", "案例數", "問題數"], runs.Select(r => new[]
        {
            r.Id.ToString(), Time(r.CreatedAt), r.Status, caseCounts.GetValueOrDefault(r.Id).ToString(), issueCounts.GetValueOrDefault(r.Id).ToString(),
        }).ToList());
    }

    private async Task AddIssuesAsync(Content content, string type, List<Issue> issues)
    {
        var rules = await db.Rules.AsNoTracking().ToDictionaryAsync(r => r.Id);
        content.Tables.Add(new ReportTable("問題清單", ["ID", "規則", "問題", "分類", "嚴重程度", "信心", "信心依據", "來源", "狀態", "路由", "URL", "瀏覽器", "解析度", "Selector", "說明", "量測", "首次發現", "最後發現", "次數", "修正建議", "截圖"],
            issues.Select(i => new[] { i.Id.ToString(), i.RuleId, i.Title, i.Category, i.Severity, i.Confidence, i.ConfidenceReason, i.Source, i.Status, i.Route, i.Url, i.Browser,
                i.Width > 0 ? $"{i.Viewport} {i.Width}×{i.Height}@{i.Dpr}" : i.Viewport, i.Selector, i.Description, i.MeasurementsJson, Time(i.FirstSeen), Time(i.LastSeen), i.OccurrenceCount.ToString(),
                rules.GetValueOrDefault(i.RuleId)?.Remediation ?? "", i.Screenshot ?? "" }).ToList()));
        content.Images.AddRange(issues.Where(i => i.Screenshot is not null && type != "run").Select(i => new ReportImage($"問題 #{i.Id} {i.Title} — {i.Route} {i.Viewport}", i.Screenshot!)));
    }

    private static string Label(string type) => type switch
    {
        "quality" => "專案品質報告",
        "run" => "測試結果報告",
        "issues" => "UI 問題報告",
        "accessibility" => "無障礙報告",
        "visual" => "視覺回歸報告",
        _ => "測試歷史報告",
    };
}
