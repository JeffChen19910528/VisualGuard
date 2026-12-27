namespace VisualGuard.Api.Domain;

/// <summary>The fixed value sets shared by services and endpoints, so none of them depends on another for a constant.</summary>
public static class Vocabulary
{
    public static readonly string[] Severities = ["Critical", "High", "Medium", "Low", "Info"];
    public static readonly string[] IssueStatuses = ["New", "Confirmed", "AcceptedRisk", "Fixed", "FalsePositive", "Reopened"];
    /// <summary>Statuses that still need attention. Arrays so that EF can translate Contains to SQL IN.</summary>
    public static readonly string[] OpenIssueStatuses = ["New", "Confirmed", "Reopened"];
    public static readonly string[] ActiveRunStatuses = ["Queued", "Running"];
    public static readonly string[] Browsers = ["chromium", "firefox", "webkit"];
    public const string StaticScanSource = "Static Source Scan";
}
