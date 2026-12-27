using System.Text.Json.Serialization;
using VisualGuard.Api.Localization;
namespace VisualGuard.Api.Data;

public class Project
{
    public int Id { get; set; }
    [JsonConverter(typeof(VerbatimStringConverter))]
    public string Name { get; set; } = "";
    [JsonConverter(typeof(VerbatimStringConverter))]
    public string Description { get; set; } = "";
    /// <summary>"Folder" or "Url".</summary>
    public string SourceType { get; set; } = "Folder";
    public string RootPath { get; set; } = "";
    public string ServeSubdir { get; set; } = "";
    public string BaseUrl { get; set; } = "";
    public bool AllowLocalhost { get; set; }
    public bool AllowPrivateNetwork { get; set; }
    public bool AuthorizationConfirmed { get; set; }
    public string StartScript { get; set; } = "";
    public string StartUrl { get; set; } = "";
    public bool StartApproved { get; set; }
    public List<string> ExtraOrigins { get; set; } = [];
    public List<string> MaskSelectors { get; set; } = [];
    public List<string> ScrollSelectors { get; set; } = [];
    public string StorageStatePath { get; set; } = "";
    public bool Explore { get; set; }
    public int MaxPages { get; set; } = 50;
    public int MaxDepth { get; set; } = 3;
    public double PixelThreshold { get; set; } = 0.1;
    public double MaxDiffRatio { get; set; } = 0.001;
    /// <summary>One of <see cref="Domain.Platforms"/>.</summary>
    public string Platform { get; set; } = "web";
    public string AppPath { get; set; } = "";
    /// <summary>Android package (optionally /activity) or iOS bundle id.</summary>
    public string AppId { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public string AppiumUrl { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class ProjectScan
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime FinishedAt { get; set; }
    public string Status { get; set; } = "Completed";
    public string Framework { get; set; } = "";
    public int FileCount { get; set; }
    public string SummaryJson { get; set; } = "{}";
    public string? Error { get; set; }
}

public class SiteRoute
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public string Path { get; set; } = "/";
    [JsonConverter(typeof(VerbatimStringConverter))]
    public string Title { get; set; } = "";
    public string Source { get; set; } = "Manual";
    public bool Enabled { get; set; } = true;
    public bool Dynamic { get; set; }
    public int? HttpStatus { get; set; }
    public string LoadStatus { get; set; } = "Unknown";
    public string? Error { get; set; }
    public DateTime? LastSeenAt { get; set; }
}

public class TestRun
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    /// <summary>"Test" or "Discovery".</summary>
    public string Kind { get; set; } = "Test";
    public string Status { get; set; } = "Queued";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? StartedAt { get; set; }
    public DateTime? FinishedAt { get; set; }
    public string ConfigJson { get; set; } = "{}";
    public string EnvironmentJson { get; set; } = "{}";
    public int Progress { get; set; }
    public int Total { get; set; }
    public string Message { get; set; } = "";
    public string? Error { get; set; }
    public int? VerifyIssueId { get; set; }
}

public class TestCase
{
    public int Id { get; set; }
    public int TestRunId { get; set; }
    public string Route { get; set; } = "";
    public string Url { get; set; } = "";
    public string Browser { get; set; } = "";
    public string BrowserVersion { get; set; } = "";
    public string Viewport { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public double Dpr { get; set; } = 1;
    public string Status { get; set; } = "";
    public string? Error { get; set; }
    [JsonConverter(typeof(VerbatimStringConverter))]
    public string Title { get; set; } = "";
    public List<string> Notes { get; set; } = [];
    public string? Screenshot { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime FinishedAt { get; set; }
    public List<TestResult> Results { get; set; } = [];
}

public class TestResult
{
    public int Id { get; set; }
    public int TestCaseId { get; set; }
    public string RuleId { get; set; } = "";
    public string Outcome { get; set; } = "";
    public string? Note { get; set; }
}

public class Issue
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public string Fingerprint { get; set; } = "";
    public string RuleId { get; set; } = "";
    public string Title { get; set; } = "";
    public string Category { get; set; } = "";
    public string Severity { get; set; } = "";
    public string Confidence { get; set; } = "";
    public string ConfidenceReason { get; set; } = "";
    public string Source { get; set; } = "";
    public string Route { get; set; } = "";
    public string Url { get; set; } = "";
    public string Browser { get; set; } = "";
    public string Viewport { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public double Dpr { get; set; } = 1;
    public string Selector { get; set; } = "";
    public string Description { get; set; } = "";
    public string MeasurementsJson { get; set; } = "{}";
    public string? Screenshot { get; set; }
    public string Status { get; set; } = "New";
    [JsonConverter(typeof(VerbatimStringConverter))]
    public string Note { get; set; } = "";
    public string VerificationNote { get; set; } = "";
    public DateTime FirstSeen { get; set; }
    public DateTime LastSeen { get; set; }
    public int OccurrenceCount { get; set; }
    public int? FirstRunId { get; set; }
    public int? LastRunId { get; set; }
}

public class IssueOccurrence
{
    public int Id { get; set; }
    public int IssueId { get; set; }
    public int? TestRunId { get; set; }
    public int? TestCaseId { get; set; }
    public DateTime SeenAt { get; set; }
    public string Message { get; set; } = "";
    public string MeasurementsJson { get; set; } = "{}";
    public string? Screenshot { get; set; }
}

public class Rule
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Category { get; set; } = "";
    public string Severity { get; set; } = "Medium";
    public string DefaultSeverity { get; set; } = "Medium";
    public string Source { get; set; } = "";
    public string Description { get; set; } = "";
    public string DetectionLogic { get; set; } = "";
    public string Remediation { get; set; } = "";
    public string Reference { get; set; } = "";
    public bool Enabled { get; set; } = true;
}

public class Baseline
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public string Route { get; set; } = "";
    public string Browser { get; set; } = "";
    public string Viewport { get; set; } = "";
    public int Version { get; set; }
    public string Path { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public int? SourceTestCaseId { get; set; }
    public bool Active { get; set; } = true;
    public string RectsJson { get; set; } = "[]";
}

public class VisualDiff
{
    public int Id { get; set; }
    public int TestCaseId { get; set; }
    public int? BaselineId { get; set; }
    public string Status { get; set; } = "";
    public int DiffPixels { get; set; }
    public double DiffRatio { get; set; }
    public string? DiffPath { get; set; }
    public string RegionsJson { get; set; } = "[]";
}

public class Report
{
    public int Id { get; set; }
    public int? ProjectId { get; set; }
    public int? TestRunId { get; set; }
    public string Type { get; set; } = "";
    public string Format { get; set; } = "";
    public string Path { get; set; } = "";
    public long Size { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class SystemSetting
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
}
