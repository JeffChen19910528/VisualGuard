using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

/// <summary>Carries one queued run through the worker and keeps its status current.</summary>
public class RunExecutor(AppDb db, Storage storage, IBrowserWorker worker, JobBuilder jobs, IssueVerification verification)
{
    public async Task ExecuteAsync(int runId, CancellationToken cancel)
    {
        var run = await db.TestRuns.FindAsync([runId], cancel);
        if (run is null || run.Status != "Queued") return;
        var project = await db.Projects.FindAsync([run.ProjectId], cancel) ?? throw new ValidationException("專案不存在");
        var config = JsonSerializer.Deserialize<RunConfig>(run.ConfigJson, Json.Options)!;
        var settings = await SettingsStore.LoadAsync(db);
        run.Status = "Running"; run.StartedAt = DateTime.UtcNow;
        run.EnvironmentJson = JsonSerializer.Serialize(new { os = Environment.OSVersion.VersionString, dotnet = Environment.Version.ToString(), app = "1.0.0", target = config.Target }, Json.Options);
        await db.SaveChangesAsync(cancel);

        var baselines = await db.Baselines.AsNoTracking().Where(b => b.ProjectId == project.Id && b.Active).ToListAsync(cancel);
        var outDir = Path.Combine(storage.Root("screenshots"), $"run-{run.Id}-{Guid.NewGuid().ToString("N")[..6]}");
        var job = await jobs.BuildAsync(run, project, config, baselines, outDir);
        var ingestor = await ResultIngestor.CreateAsync(db, storage, run, baselines);

        var discovered = 0; var problems = 0;
        await worker.RunAsync(job, async e =>
        {
            switch (e.GetProperty("type").GetString())
            {
                case "progress":
                    run.Progress = e.GetProperty("done").GetInt32();
                    run.Total = e.GetProperty("total").GetInt32();
                    run.Message = e.GetProperty("message").GetString() ?? "";
                    break;
                case "route": discovered++; await ingestor.AddRouteAsync(e.Deserialize<WorkerRoute>(Json.Options)!); break;
                case "testcase": if (!await ingestor.AddCaseAsync(e.Deserialize<WorkerCase>(Json.Options)!)) problems++; break;
                case "log": run.Message = e.GetProperty("message").GetString() ?? ""; break;
            }
            await db.SaveChangesAsync(cancel);
        }, TimeSpan.FromMinutes(settings.RunTimeoutMinutes), cancel);

        run.Status = problems > 0 ? "CompletedWithErrors" : "Completed";
        run.FinishedAt = DateTime.UtcNow;
        run.Progress = run.Total;
        if (run.Kind == "Discovery") run.Message = $"發現 {discovered} 個路由";
        if (run.VerifyIssueId is { } issueId) await verification.ConcludeAsync(run, issueId);
        await db.SaveChangesAsync(cancel);
    }

    public async Task FailAsync(int runId, string status, string? error)
    {
        db.ChangeTracker.Clear();
        var run = await db.TestRuns.FindAsync(runId);
        if (run is null) return;
        run.Status = status; run.Error = error; run.FinishedAt = DateTime.UtcNow;
        if (run.VerifyIssueId is { } id) await verification.AbandonAsync(run, id);
        await db.SaveChangesAsync();
    }
}
