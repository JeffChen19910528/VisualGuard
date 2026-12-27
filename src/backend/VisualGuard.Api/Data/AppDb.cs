using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace VisualGuard.Api.Data;

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<ProjectScan> ProjectScans => Set<ProjectScan>();
    public DbSet<SiteRoute> Routes => Set<SiteRoute>();
    public DbSet<TestRun> TestRuns => Set<TestRun>();
    public DbSet<TestCase> TestCases => Set<TestCase>();
    public DbSet<TestResult> TestResults => Set<TestResult>();
    public DbSet<Issue> Issues => Set<Issue>();
    public DbSet<IssueOccurrence> IssueOccurrences => Set<IssueOccurrence>();
    public DbSet<Rule> Rules => Set<Rule>();
    public DbSet<Baseline> Baselines => Set<Baseline>();
    public DbSet<VisualDiff> VisualDiffs => Set<VisualDiff>();
    public DbSet<Report> Reports => Set<Report>();
    public DbSet<SystemSetting> SystemSettings => Set<SystemSetting>();

    protected override void ConfigureConventions(ModelConfigurationBuilder builder) =>
        builder.Properties<DateTime>().HaveConversion<UtcConverter>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        // Existing projects predate app testing and are all web projects.
        b.Entity<Project>().Property(x => x.Platform).HasDefaultValue("web");
        b.Entity<ProjectScan>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        b.Entity<SiteRoute>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        b.Entity<SiteRoute>().HasIndex(x => new { x.ProjectId, x.Path }).IsUnique();
        b.Entity<TestRun>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        b.Entity<TestCase>().HasOne<TestRun>().WithMany().HasForeignKey(x => x.TestRunId);
        b.Entity<TestCase>().HasMany(x => x.Results).WithOne().HasForeignKey(x => x.TestCaseId);
        b.Entity<TestResult>().HasIndex(x => x.Outcome);
        b.Entity<Issue>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        b.Entity<Issue>().HasIndex(x => new { x.ProjectId, x.Fingerprint }).IsUnique();
        b.Entity<IssueOccurrence>().HasOne<Issue>().WithMany().HasForeignKey(x => x.IssueId);
        // Occurrences are looked up by run and by case far more often than by issue.
        b.Entity<IssueOccurrence>().HasIndex(x => new { x.TestRunId, x.IssueId });
        b.Entity<IssueOccurrence>().HasIndex(x => x.TestCaseId);
        b.Entity<Baseline>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId);
        b.Entity<Baseline>().HasIndex(x => new { x.ProjectId, x.Route, x.Browser, x.Viewport, x.Version }).IsUnique();
        b.Entity<VisualDiff>().HasOne<TestCase>().WithMany().HasForeignKey(x => x.TestCaseId);
        b.Entity<VisualDiff>().HasOne<Baseline>().WithMany().HasForeignKey(x => x.BaselineId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<Report>().HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<SystemSetting>().HasKey(x => x.Key);
    }

    private sealed class UtcConverter() : ValueConverter<DateTime, DateTime>(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
}

/// <summary>Lets `dotnet ef` create migrations without starting the web host.</summary>
public class DesignFactory : IDesignTimeDbContextFactory<AppDb>
{
    public AppDb CreateDbContext(string[] args) => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=design.db").Options);
}
