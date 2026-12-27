using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Localization;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Creates, finds and removes report files.</summary>
public partial class ReportService(AppDb db, Storage storage, ReportBuilder builder, IEnumerable<IReportRenderer> renderers)
{
    public static readonly string[] Types = ["quality", "run", "issues", "accessibility", "visual", "history"];

    [GeneratedRegex(@"(?i)([?&#;](?:[\w-]*(?:token|key|secret|password|passwd|pwd|auth|session|sig)[\w-]*)=)[^&#\s""'\\]+")]
    private static partial Regex SecretParameter();

    public async Task<Report> CreateAsync(string type, string format, int? projectId, int? runId)
    {
        if (!Types.Contains(type)) throw new ValidationException("未知的報告類型");
        var renderer = renderers.FirstOrDefault(r => r.Format == format) ?? throw new ValidationException("未知的報告格式");
        var run = runId is null ? null : await db.TestRuns.FindAsync(runId) ?? throw new ValidationException("找不到測試紀錄");
        projectId = run?.ProjectId ?? projectId;
        var project = await db.Projects.FindAsync(projectId ?? 0) ?? throw new ValidationException("請選擇專案");
        if (type is "run" or "visual" && run is null)
        {
            run = await db.TestRuns.Where(r => r.ProjectId == project.Id && r.Kind == "Test" && r.FinishedAt != null).OrderByDescending(r => r.Id).FirstOrDefaultAsync()
                  ?? throw new ValidationException("此專案尚無完成的測試");
        }

        var document = Translator.Report(Redact(await builder.BuildAsync(type, project, run)), project.Name);
        var relative = $"{type}-p{project.Id}-{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid().ToString("N")[..6]}.{format}";
        var full = PathGuard.Combine(storage.Root("reports"), relative);
        await File.WriteAllTextAsync(full, renderer.Render(document), new UTF8Encoding(renderer.ByteOrderMark));
        var report = new Report { ProjectId = project.Id, TestRunId = run?.Id, Type = type, Format = format, Path = $"reports/{relative}", Size = new FileInfo(full).Length };
        db.Reports.Add(report);
        await db.SaveChangesAsync();
        return report;
    }

    public async Task DeleteAsync(Report report)
    {
        db.Reports.Remove(report);
        await db.SaveChangesAsync();
        storage.Delete(report.Path);
    }

    public static string RedactSecrets(string value) => SecretParameter().Replace(value, "$1[redacted]");

    private static ReportDocument Redact(ReportDocument d) => d with
    {
        Meta = d.Meta.ToDictionary(m => m.Key, m => RedactSecrets(m.Value)),
        Tables = d.Tables.Select(t => t with { Rows = t.Rows.Select(r => r.Select(RedactSecrets).ToArray()).ToList() }).ToList(),
        Images = d.Images.Select(i => i with { Caption = RedactSecrets(i.Caption) }).ToList(),
    };
}
