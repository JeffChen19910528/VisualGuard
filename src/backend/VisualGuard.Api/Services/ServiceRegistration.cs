namespace VisualGuard.Api.Services;

/// <summary>The one place that knows which implementation backs each dependency.</summary>
public static class ServiceRegistration
{
    public static IServiceCollection AddVisualGuardServices(this IServiceCollection services)
    {
        services.AddSingleton<IBrowserWorker, WorkerClient>();
        services.AddSingleton<RunQueue>();
        services.AddHostedService<RunWorker>();

        services.AddScoped<ProjectService>();
        services.AddScoped<RouteService>();
        services.AddScoped<ScanService>();
        services.AddScoped<RunService>();
        services.AddScoped<JobBuilder>();
        services.AddScoped<RunExecutor>();
        services.AddScoped<IssueService>();
        services.AddScoped<IssueVerification>();
        services.AddScoped<RunQueries>();
        services.AddScoped<DashboardQuery>();
        services.AddScoped<BaselineService>();
        services.AddScoped<CaptureComparer>();
        services.AddScoped<VisualQueries>();
        services.AddScoped<SettingsService>();
        services.AddScoped<BackupService>();
        services.AddScoped<Diagnostics>();

        services.AddScoped<ReportBuilder>();
        services.AddScoped<ReportService>();
        services.AddSingleton<IReportRenderer, HtmlReportRenderer>();
        services.AddSingleton<IReportRenderer, JsonReportRenderer>();
        services.AddSingleton<IReportRenderer, CsvReportRenderer>();
        services.AddSingleton<IReportRenderer, MarkdownReportRenderer>();
        return services;
    }
}
