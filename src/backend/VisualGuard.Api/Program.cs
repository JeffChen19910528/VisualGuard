using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Endpoints;
using VisualGuard.Api.Localization;
using VisualGuard.Api.Security;
using VisualGuard.Api.Services;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = AppContext.BaseDirectory });

var dataDir = builder.Configuration["VisualGuard:DataDir"] ?? Environment.GetEnvironmentVariable("VISUALGUARD_DATA") ?? DefaultDataDir();
var storage = new Storage(dataDir);
var port = builder.Configuration.GetValue("VisualGuard:Port", 5290);

// Loopback only; no configuration switch exposes the API to the network.
builder.WebHost.ConfigureKestrel(k => { k.ListenLocalhost(port); k.Limits.MaxRequestBodySize = 1_000_000; });
builder.Logging.AddFilter("Microsoft", LogLevel.Warning);

builder.Services.AddSingleton(storage);
builder.Services.AddSingleton(new ApiToken(storage.DataDir));
builder.Services.AddDbContext<AppDb>(o => o.UseSqlite($"Data Source={storage.DbPath};Foreign Keys=True"));
builder.Services.AddVisualGuardServices();
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new LocalizedStringConverter()));

var app = builder.Build();
await DatabaseInitializer.InitializeAsync(app.Services);

// The language of answers: an explicit header, else the cookie the dashboard sets; Traditional Chinese by default.
app.Use((context, next) =>
{
    var requested = context.Request.Headers[Translator.Header].FirstOrDefault() ?? context.Request.Cookies[Translator.Cookie];
    Translator.Use(string.Equals(requested, "en", StringComparison.OrdinalIgnoreCase));
    return next(context);
});
app.UseMiddleware<ErrorHandling>();
app.UseMiddleware<ApiSecurity>();

var webRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
if (builder.Configuration["VisualGuard:WebRoot"] is { Length: > 0 } custom) webRoot = custom;
if (Directory.Exists(webRoot))
{
    var files = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(Path.GetFullPath(webRoot));
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
    app.MapFallback(context =>
    {
        if (context.Request.Path.StartsWithSegments("/api")) { context.Response.StatusCode = 404; return Task.CompletedTask; }
        context.Response.ContentType = "text/html; charset=utf-8";
        return context.Response.SendFileAsync(files.GetFileInfo("index.html"));
    });
}

var api = app.MapGroup("/api");
api.MapProjects();
api.MapRuns();
api.MapIssues();
api.MapVisual();
api.MapSystem();
app.Run();

static string DefaultDataDir()
{
    // Inside a source checkout or install folder use <root>/data; otherwise next to the binaries.
    for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        if (File.Exists(Path.Combine(dir.FullName, "scripts", "start.ps1"))) return Path.Combine(dir.FullName, "data");
    return Path.Combine(AppContext.BaseDirectory, "data");
}

public partial class Program;
