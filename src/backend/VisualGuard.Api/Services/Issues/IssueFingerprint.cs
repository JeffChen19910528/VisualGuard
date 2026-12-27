using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace VisualGuard.Api.Services;

/// <summary>Identity of an issue across runs.</summary>
public static partial class IssueFingerprint
{
    [GeneratedRegex(@"\d+")] private static partial Regex Digits();

    public static string Of(string ruleId, string route, string browser, string viewport, string selector, string discriminator) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', ruleId, route, browser, viewport, selector, discriminator))))[..32];

    public static string Discriminator(string ruleId, string selector, string message, string measurements)
    {
        using var json = JsonDocument.Parse(measurements);
        if (json.RootElement.TryGetProperty("axeRule", out var axe)) return axe.GetString()!;
        // Page-level errors have no element, so the message (minus volatile numbers) identifies them.
        return selector.Length == 0 && ruleId.StartsWith("VG-RUN") && ruleId != "VG-RUN-001" ? Digits().Replace(message, "#") : "";
    }
}
