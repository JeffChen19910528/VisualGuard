using System.Collections.Concurrent;
using System.Threading.Channels;

namespace VisualGuard.Api.Services;

public class RunQueue
{
    private readonly Channel<int> _channel = Channel.CreateUnbounded<int>();
    private readonly ConcurrentDictionary<int, CancellationTokenSource> _active = new();
    public void Enqueue(int runId) => _channel.Writer.TryWrite(runId);
    public IAsyncEnumerable<int> ReadAllAsync(CancellationToken token) => _channel.Reader.ReadAllAsync(token);
    public CancellationTokenSource Begin(int runId, CancellationToken stopping) =>
        _active.GetOrAdd(runId, _ => CancellationTokenSource.CreateLinkedTokenSource(stopping));
    public void End(int runId) { if (_active.TryRemove(runId, out var source)) source.Dispose(); }
    public void Cancel(int runId) { if (_active.TryGetValue(runId, out var source)) source.Cancel(); }
}

/// <summary>Executes queued runs one at a time so evidence and timings of different runs do not disturb each other.</summary>
public class RunWorker(RunQueue queue, IServiceScopeFactory scopes, ILogger<RunWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stopping)
    {
        await foreach (var runId in queue.ReadAllAsync(stopping))
        {
            using var scope = scopes.CreateScope();
            var executor = scope.ServiceProvider.GetRequiredService<RunExecutor>();
            var source = queue.Begin(runId, stopping);
            try { await executor.ExecuteAsync(runId, source.Token); }
            catch (Exception e)
            {
                log.LogError("Run {RunId} failed: {Type} {Message}", runId, e.GetType().Name, e.Message);
                await executor.FailAsync(runId, stopping.IsCancellationRequested ? "Interrupted" : source.IsCancellationRequested ? "Cancelled" : "Failed",
                    source.IsCancellationRequested ? null : e.Message);
            }
            finally { queue.End(runId); }
        }
    }
}
