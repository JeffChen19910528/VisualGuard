namespace VisualGuard.Api.Services;

public record ReportTable(string Title, string[] Columns, List<string[]> Rows);
public record ReportImage(string Caption, string Stored);
public record ReportDocument(string Title, Dictionary<string, string> Meta, List<ReportTable> Tables, List<ReportImage> Images, List<string> Notes);
