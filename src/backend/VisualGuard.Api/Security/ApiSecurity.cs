using System.Security.Cryptography;
using System.Text;

namespace VisualGuard.Api.Security;

/// <summary>Local single-user protection: loopback Host check, per-install token, CSRF header and response headers.</summary>
public class ApiSecurity(RequestDelegate next, ApiToken token)
{
    private static readonly string[] Hosts = ["127.0.0.1", "localhost", "[::1]"];
    private const string Cookie = "vg_token";

    public async Task InvokeAsync(HttpContext context)
    {
        var request = context.Request;
        var headers = context.Response.Headers;
        headers["X-Content-Type-Options"] = "nosniff";
        headers["X-Frame-Options"] = "DENY";
        headers["Referrer-Policy"] = "no-referrer";
        headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

        // Refusing foreign Host names stops DNS-rebinding pages from reaching this API.
        if (!Hosts.Contains(request.Host.Host)) { context.Response.StatusCode = 421; return; }

        if (request.Path == "/" && request.Query.TryGetValue("token", out var given))
        {
            if (token.Matches(given))
                context.Response.Cookies.Append(Cookie, token.Value, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Strict, IsEssential = true, MaxAge = TimeSpan.FromDays(30) });
            context.Response.Redirect("/");
            return;
        }

        if (request.Path.StartsWithSegments("/api") && request.Path != "/api/health")
        {
            var byHeader = token.Matches(request.Headers["X-Api-Token"]);
            if (!byHeader && !token.Matches(request.Cookies[Cookie]))
            {
                context.Response.StatusCode = 401;
                await context.Response.WriteAsJsonAsync(new { error = "未授權：請用 scripts\\start.ps1 開啟的網址進入" });
                return;
            }
            if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method))
            {
                var origin = request.Headers.Origin.ToString();
                var sameOrigin = origin.Length == 0 || origin.Equals($"{request.Scheme}://{request.Host}", StringComparison.OrdinalIgnoreCase);
                if (!sameOrigin || (!byHeader && request.Headers["X-VisualGuard"] != "1")) { context.Response.StatusCode = 403; return; }
            }
            headers.CacheControl = "no-store";
        }
        await next(context);
    }
}

public class ApiToken
{
    public string Value { get; }

    public ApiToken(string dataDir)
    {
        var file = Path.Combine(dataDir, "api-token");
        if (!File.Exists(file)) File.WriteAllText(file, Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
        Value = File.ReadAllText(file).Trim();
    }

    public bool Matches(string? candidate) =>
        candidate is not null && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(candidate), Encoding.UTF8.GetBytes(Value));
}
