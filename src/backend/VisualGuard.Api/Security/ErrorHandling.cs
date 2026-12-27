using VisualGuard.Api.Services;

namespace VisualGuard.Api.Security;

/// <summary>Maps exceptions to responses without leaking internal details.</summary>
public class ErrorHandling(RequestDelegate next, ILogger<ErrorHandling> log)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try { await next(context); }
        catch (Exception e) when (!context.Response.HasStarted && e is ValidationException or WorkerException or BadHttpRequestException)
        {
            context.Response.StatusCode = 400;
            await context.Response.WriteAsJsonAsync(new { error = e is BadHttpRequestException ? "請求格式錯誤" : e.Message });
        }
        catch (Exception e) when (!context.Response.HasStarted)
        {
            log.LogError("Unhandled {Type}: {Message}", e.GetType().Name, e.Message);
            context.Response.StatusCode = 500;
            await context.Response.WriteAsJsonAsync(new { error = "內部錯誤，詳情請見記錄檔" });
        }
    }
}
