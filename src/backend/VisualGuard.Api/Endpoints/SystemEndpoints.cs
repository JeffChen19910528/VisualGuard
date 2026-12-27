using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public record ReportInput(string Type, string Format, int? ProjectId, int? RunId);
public record RuleInput(bool? Enabled, string? Severity);

public static class SystemEndpoints
{
    public static void MapSystem(this IEndpointRouteBuilder api)
    {
        api.MapGet("/health", () => new { status = "ok", product = "VisualGuard", version = "1.0.0" });

        api.MapGet("/dashboard", async (DashboardQuery dashboard) => await dashboard.GetAsync());

        // Evidence images only, addressed by stored key and confined to managed folders.
        api.MapGet("/files", (string path, Storage storage) =>
        {
            var full = storage.Resolve(path);
            return full.EndsWith(".png", StringComparison.OrdinalIgnoreCase) && !path.StartsWith("reports/") && File.Exists(full)
                ? Results.File(full, "image/png") : Results.NotFound();
        });

        api.MapGet("/reports", async (AppDb db) =>
        {
            var names = await db.Projects.ToDictionaryAsync(p => p.Id, p => p.Name);
            return (await db.Reports.AsNoTracking().OrderByDescending(r => r.Id).ToListAsync()).Select(r => new { report = r, projectName = names.GetValueOrDefault(r.ProjectId ?? 0, "") });
        });
        api.MapPost("/reports", async (ReportInput input, ReportService reports) => Results.Ok(await reports.CreateAsync(input.Type, input.Format, input.ProjectId, input.RunId)));
        api.MapGet("/reports/{id:int}/download", async (int id, AppDb db, Storage storage, HttpContext context) =>
        {
            var report = await db.Reports.FindAsync(id);
            if (report is null) return Results.NotFound();
            var full = storage.Resolve(report.Path);
            if (!File.Exists(full)) return Results.NotFound();
            context.Response.Headers.ContentSecurityPolicy = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
            var type = report.Format switch { "html" => "text/html; charset=utf-8", "json" => "application/json", "csv" => "text/csv; charset=utf-8", _ => "text/markdown; charset=utf-8" };
            return Results.File(full, type, Path.GetFileName(full));
        });
        api.MapDelete("/reports/{id:int}", async (int id, AppDb db, ReportService reports) =>
        {
            var report = await db.Reports.FindAsync(id);
            if (report is null) return Results.NotFound();
            await reports.DeleteAsync(report);
            return Results.NoContent();
        });

        api.MapGet("/rules", async (AppDb db) => await db.Rules.OrderBy(r => r.Id).ToListAsync());
        api.MapPut("/rules/{id}", async (string id, RuleInput input, AppDb db) =>
        {
            var rule = await db.Rules.FindAsync(id);
            if (rule is null) return Results.NotFound();
            if (input.Enabled is { } enabled) rule.Enabled = enabled;
            if (input.Severity is not null)
            {
                if (!Vocabulary.Severities.Contains(input.Severity)) throw new ValidationException("未知的嚴重程度");
                rule.Severity = input.Severity;
            }
            await db.SaveChangesAsync();
            return Results.Ok(rule);
        });

        api.MapGet("/settings", async (AppDb db, Storage storage) => new
        {
            settings = await SettingsStore.LoadAsync(db),
            effective = Storage.Kinds.ToDictionary(k => k, storage.Root),
            dataDir = storage.DataDir,
        });
        api.MapPut("/settings", async (AppSettings input, SettingsService settings) => Results.Ok(await settings.SaveAsync(input)));

        api.MapGet("/diagnostics", async (Diagnostics diagnostics, CancellationToken cancel) => await diagnostics.RunAsync(cancel));
        api.MapGet("/backups", (BackupService backups) => backups.List());
        api.MapPost("/backups", async (BackupService backups) => Results.Ok(new { name = await backups.CreateAsync() }));
        api.MapPost("/backups/{name}/restore", async (string name, BackupService backups) => { await backups.RestoreAsync(name); return Results.Ok(); });
    }
}
