using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Localization;

/// <summary>
/// Messages are written and stored in Traditional Chinese; English is produced on the way out, so records made
/// before a language switch are translated too. en.json maps each Chinese template ({0}, {1}…) to English.
/// </summary>
public static partial class Translator
{
    public const string Header = "X-VisualGuard-Lang", Cookie = "vg_lang";
    private static readonly AsyncLocal<bool> Requested = new();
    private static readonly Dictionary<string, string> Exact = Load();
    private static readonly (string Prefix, Regex Pattern, string English)[] Templates = Exact
        .Where(e => Placeholder().IsMatch(e.Key))
        .OrderByDescending(e => Placeholder().Replace(e.Key, "").Length)
        .Select(e => (Placeholder().Split(e.Key)[0], Compile(e.Key), e.Value)).ToArray();
    private static readonly JsonSerializerOptions Embedded = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    [GeneratedRegex(@"\{\d+\}")] private static partial Regex Placeholder();
    [GeneratedRegex(@"[\u3400-\u9fff]")] private static partial Regex Chinese();

    public static bool English => Requested.Value;

    /// <summary>Selects the language for everything that follows in this request.</summary>
    public static void Use(bool english) => Requested.Value = english;

    /// <summary>The text in the language of the current request.</summary>
    public static string T(string text) => Requested.Value ? ToEnglish(text) : text;

    /// <summary>The English for a stored message; text without a translation is returned unchanged.</summary>
    public static string ToEnglish(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        // Stored JSON may hold Chinese as \uXXXX escapes, so it is opened before looking for Chinese.
        if (text[0] is '{' or '[' && (text.Contains("\\u") || Chinese().IsMatch(text)) && Json(text) is { } json) return json;
        if (!Chinese().IsMatch(text)) return text;
        if (Exact.TryGetValue(text, out var english)) return english;
        // Lists of notes are joined with a full-width semicolon.
        if (text.Contains('；')) return string.Join("; ", text.Split('；').Select(ToEnglish));
        foreach (var (prefix, pattern, template) in Templates)
        {
            // Most templates are ruled out by their fixed opening, without running the expression.
            if (!text.StartsWith(prefix, StringComparison.Ordinal)) continue;
            var match = pattern.Match(text);
            if (match.Success) return Placeholder().Replace(template, hole => ToEnglish(match.Groups["p" + hole.Value[1..^1]].Value));
        }
        return text;
    }

    private static Regex Compile(string key)
    {
        var parts = Regex.Split(key, @"\{(\d+)\}");
        var pattern = string.Concat(parts.Select((part, i) => i % 2 == 0 ? Regex.Escape(part) : $"(?<p{part}>.*?)"));
        return new Regex($"^{pattern}$", RegexOptions.Singleline | RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1));
    }

    private static string? Json(string text)
    {
        JsonNode? node;
        try { node = JsonNode.Parse(text); } catch (JsonException) { return null; }
        static JsonNode? Walk(JsonNode? n) => n switch
        {
            JsonObject o => new JsonObject(o.Select(p => KeyValuePair.Create(p.Key, Walk(p.Value)))),
            JsonArray a => new JsonArray(a.Select(Walk).ToArray()),
            JsonValue v when v.TryGetValue<string>(out var s) => JsonValue.Create(ToEnglish(s)),
            _ => n?.DeepClone(),
        };
        return Walk(node)?.ToJsonString(Embedded);
    }

    private static Dictionary<string, string> Load()
    {
        using var stream = typeof(Translator).Assembly.GetManifestResourceStream("en.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!;
    }

    /// <summary>Translates a finished report, leaving the project's own name as typed.</summary>
    public static ReportDocument Report(ReportDocument d, string projectName)
    {
        if (!English) return d;
        string Keep(string value) => value == projectName ? value : ToEnglish(value);
        return d with
        {
            Title = ToEnglish(d.Title),
            Meta = d.Meta.ToDictionary(m => ToEnglish(m.Key), m => Keep(m.Value)),
            Tables = d.Tables.Select(t => new ReportTable(ToEnglish(t.Title), t.Columns.Select(ToEnglish).ToArray(), t.Rows.Select(r => r.Select(Keep).ToArray()).ToList())).ToList(),
            Images = d.Images.Select(i => i with { Caption = ToEnglish(i.Caption) }).ToList(),
            Notes = d.Notes.Select(ToEnglish).ToList(),
        };
    }
}

/// <summary>Applies the request's language to every string in API responses.</summary>
public sealed class LocalizedStringConverter : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) => reader.GetString();
    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) => writer.WriteStringValue(Translator.T(value));
    public override string ReadAsPropertyName(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) => reader.GetString()!;
    public override void WriteAsPropertyName(Utf8JsonWriter writer, string value, JsonSerializerOptions options) => writer.WritePropertyName(value);
}

/// <summary>Marks text the user typed or that came from the tested target; it is never translated.</summary>
public sealed class VerbatimStringConverter : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) => reader.GetString();
    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) => writer.WriteStringValue(value);
}
