using System.Net;
using System.Text;
using System.Text.Json;
using VisualGuard.Api.Localization;

namespace VisualGuard.Api.Services;

/// <summary>Turns a report document into one file format. A new format is a new implementation registered in Program.</summary>
public interface IReportRenderer
{
    string Format { get; }
    bool ByteOrderMark => false;
    string Render(ReportDocument document);
}

public class HtmlReportRenderer(Storage storage) : IReportRenderer
{
    private const long MaxImageBytes = 40_000_000;
    public string Format => "html";

    public string Render(ReportDocument d)
    {
        static string E(string s) => WebUtility.HtmlEncode(s);
        var html = new StringBuilder("<!doctype html><html lang=\"zh-Hant\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
            .Append("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">")
            .Append("<title>").Append(E(d.Title)).Append("</title><style>body{font-family:'Segoe UI','Microsoft JhengHei',sans-serif;margin:24px;color:#1a1a1a}table{border-collapse:collapse;margin-bottom:24px;font-size:13px}th,td{border:1px solid #bbb;padding:4px 8px;text-align:left;vertical-align:top;max-width:360px;overflow-wrap:anywhere}th{background:#f0f3f8}.wrap{overflow-x:auto}img{max-width:100%;max-height:900px;border:1px solid #ccc}figure{margin:0 0 24px}</style></head><body>")
            .Append("<h1>").Append(E(d.Title)).Append("</h1><table>");
        foreach (var (key, value) in d.Meta) html.Append("<tr><th>").Append(E(key)).Append("</th><td>").Append(E(value)).Append("</td></tr>");
        html.Append("</table>");
        foreach (var note in d.Notes) html.Append("<p><strong>").Append(E(note)).Append("</strong></p>");
        foreach (var table in d.Tables)
        {
            html.Append("<h2>").Append(E(table.Title)).Append("</h2><div class=\"wrap\"><table><tr>");
            foreach (var column in table.Columns) html.Append("<th>").Append(E(column)).Append("</th>");
            html.Append("</tr>");
            foreach (var row in table.Rows) { html.Append("<tr>"); foreach (var cell in row) html.Append("<td>").Append(E(cell)).Append("</td>"); html.Append("</tr>"); }
            html.Append("</table></div>");
        }
        if (d.Images.Count > 0) html.Append("<h2>").Append(E(Translator.T("證據截圖"))).Append("</h2>");
        long used = 0; var omitted = 0;
        foreach (var image in d.Images)
        {
            var path = storage.Resolve(image.Stored);
            var info = new FileInfo(path);
            if (!info.Exists || used + info.Length > MaxImageBytes) { omitted++; continue; }
            used += info.Length;
            html.Append("<figure><figcaption>").Append(E(image.Caption)).Append("</figcaption><img alt=\"").Append(E(image.Caption))
                .Append("\" src=\"data:image/png;base64,").Append(Convert.ToBase64String(File.ReadAllBytes(path))).Append("\"></figure>");
        }
        if (omitted > 0) html.Append("<p>").Append(E(Translator.T($"有 {omitted} 張截圖因檔案遺失或超過報告大小上限而未嵌入。"))).Append("</p>");
        return html.Append("</body></html>").ToString();
    }
}

public class JsonReportRenderer : IReportRenderer
{
    public string Format => "json";

    public string Render(ReportDocument d) => JsonSerializer.Serialize(new
    {
        title = d.Title,
        meta = d.Meta,
        notes = d.Notes,
        tables = d.Tables.Select(t => new { title = t.Title, rows = t.Rows.Select(r => t.Columns.Zip(r).ToDictionary(x => x.First, x => x.Second)) }),
        evidence = d.Images,
    }, new JsonSerializerOptions(Json.Options) { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.Create(System.Text.Unicode.UnicodeRanges.All) });
}

public class CsvReportRenderer : IReportRenderer
{
    public string Format => "csv";
    public bool ByteOrderMark => true; // lets spreadsheets detect UTF-8

    /// <summary>Quotes every cell and neutralises spreadsheet formula prefixes.</summary>
    public static string Cell(string value)
    {
        if (value.Length > 0 && "=+-@\t\r".Contains(value[0])) value = "'" + value;
        return "\"" + value.Replace("\"", "\"\"") + "\"";
    }

    public string Render(ReportDocument d)
    {
        var csv = new StringBuilder();
        csv.AppendLine(Cell(d.Title));
        foreach (var (key, value) in d.Meta) csv.AppendLine($"{Cell(key)},{Cell(value)}");
        foreach (var note in d.Notes) csv.AppendLine(Cell(note));
        foreach (var table in d.Tables)
        {
            csv.AppendLine().AppendLine(Cell(table.Title)).AppendLine(string.Join(',', table.Columns.Select(Cell)));
            foreach (var row in table.Rows) csv.AppendLine(string.Join(',', row.Select(Cell)));
        }
        return csv.ToString();
    }
}

public class MarkdownReportRenderer : IReportRenderer
{
    public string Format => "md";

    public string Render(ReportDocument d)
    {
        static string M(string s) => WebUtility.HtmlEncode(s).Replace("|", "\\|").Replace("\r", "").Replace("\n", " ");
        var md = new StringBuilder($"# {M(d.Title)}\n\n");
        foreach (var (key, value) in d.Meta) md.Append($"- **{M(key)}**: {M(value)}\n");
        foreach (var note in d.Notes) md.Append($"\n> {M(note)}\n");
        foreach (var table in d.Tables)
        {
            md.Append($"\n## {M(table.Title)}\n\n| {string.Join(" | ", table.Columns.Select(M))} |\n|{string.Concat(table.Columns.Select(_ => "---|"))}\n");
            foreach (var row in table.Rows) md.Append($"| {string.Join(" | ", row.Select(M))} |\n");
        }
        if (d.Images.Count > 0) md.Append($"\n## {Translator.T("證據檔案")}\n\n").AppendJoin('\n', d.Images.Select(i => $"- {M(i.Caption)}: `{i.Stored}`")).Append('\n');
        return md.ToString();
    }
}
