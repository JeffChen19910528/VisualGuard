using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;

namespace VisualGuard.Api.Services;

/// <summary>Brings the database and the rule catalog up to date at start-up.</summary>
public static class DatabaseInitializer
{
    public static async Task InitializeAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var storage = scope.ServiceProvider.GetRequiredService<Storage>();
        // Keep a copy of the database before changing its schema.
        var pending = (await db.Database.GetPendingMigrationsAsync()).ToList();
        if (pending.Count > 0 && File.Exists(storage.DbPath) && (await db.Database.GetAppliedMigrationsAsync()).Any())
            File.Copy(storage.DbPath, Path.Combine(storage.BackupsDir, $"pre-migration-{DateTime.UtcNow:yyyyMMdd-HHmmss}.db"));
        await db.Database.MigrateAsync();

        using var stream = typeof(Program).Assembly.GetManifestResourceStream("rules.json")!;
        var catalog = JsonSerializer.Deserialize<List<Rule>>(stream, Json.Options)!;
        var existing = await db.Rules.ToDictionaryAsync(r => r.Id);
        foreach (var rule in catalog)
        {
            rule.DefaultSeverity = rule.Severity;
            if (!existing.TryGetValue(rule.Id, out var current)) { db.Rules.Add(rule); continue; }
            if (current.Severity == current.DefaultSeverity) current.Severity = rule.Severity;
            current.DefaultSeverity = rule.DefaultSeverity;
            // Text follows the shipped catalog; the user's enabled flag and severity are kept.
            current.Name = rule.Name; current.Category = rule.Category; current.Source = rule.Source; current.Description = rule.Description;
            current.DetectionLogic = rule.DetectionLogic; current.Remediation = rule.Remediation; current.Reference = rule.Reference;
        }

        foreach (var run in await db.TestRuns.Where(r => Vocabulary.ActiveRunStatuses.Contains(r.Status)).ToListAsync())
        {
            run.Status = "Interrupted"; run.FinishedAt = DateTime.UtcNow; run.Error = "VisualGuard 在測試完成前停止";
        }
        await db.SaveChangesAsync();
        storage.Apply(await SettingsStore.LoadAsync(db));
    }
}
