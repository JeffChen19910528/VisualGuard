using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public static class RoutePaths
{
    public static string Clean(string? input)
    {
        var path = (input ?? "").Trim();
        if (!path.StartsWith('/') || path.StartsWith("//") || path.Contains('\\') || path.Length > 500 || path.Any(char.IsControl) || path.Contains('|'))
            throw new ValidationException("路由必須以單一 / 開頭，且不可包含網域");
        return path;
    }
}
