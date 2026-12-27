using System.Text.Json;

namespace VisualGuard.Api.Services;

// The shape of the worker's "testcase" and "route" lines; the only place the backend depends on that format.
public record WorkerCheck(string RuleId, string Outcome, string? Note);
public record WorkerVisual(string Status, int DiffPixels, double DiffRatio, string? DiffPath, JsonElement? Regions);
public record WorkerFinding(
    string RuleId, string? Severity, string? Confidence, string? ConfidenceReason, string? Source, string? Selector, string? Message,
    JsonElement? Measurements, string? Screenshot);
public record WorkerCase(
    string Route, string Url, string Browser, string? BrowserVersion, ViewportDef Viewport, string Status, string? Error, string? Title,
    List<string>? Notes, string? Screenshot, DateTime? StartedAt, DateTime? FinishedAt, List<WorkerCheck> Checks, WorkerVisual? Visual,
    List<WorkerFinding> Findings);
public record WorkerRoute(string Route, string? Title, int? HttpStatus, bool Ok, string? Error);
