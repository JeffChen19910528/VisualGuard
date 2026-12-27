using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace VisualGuard.Api.Services;

public class WorkerException(string message) : Exception(message);

/// <summary>The browser engine as the backend sees it, so run logic does not depend on how it is hosted.</summary>
public interface IBrowserWorker
{
    string NodePath { get; }
    string ScriptPath { get; }
    string NpmCliPath { get; }
    Task RunAsync(object job, Func<JsonElement, Task> onEvent, TimeSpan timeout, CancellationToken cancel);
}

/// <summary>Runs the Node worker as a child process: job file in, JSON lines out. No listening port.</summary>
public class WorkerClient(Storage storage, IConfiguration config) : IBrowserWorker
{
    public string NodePath => config["VisualGuard:NodePath"] is { Length: > 0 } p ? p : FindOnPath(OperatingSystem.IsWindows() ? "node.exe" : "node") ?? "node";

    public string ScriptPath
    {
        get
        {
            if (config["VisualGuard:WorkerScript"] is { Length: > 0 } configured) return configured;
            for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            {
                var candidate = Path.Combine(dir.FullName, "src", "worker", "dist", "main.js");
                if (File.Exists(candidate)) return candidate;
                candidate = Path.Combine(dir.FullName, "worker", "dist", "main.js");
                if (File.Exists(candidate)) return candidate;
            }
            return Path.GetFullPath("src/worker/dist/main.js");
        }
    }

    public string NpmCliPath
    {
        get
        {
            // Windows keeps npm next to node.exe; Unix installs put it in ../lib.
            var node = File.Exists(NodePath) ? File.ResolveLinkTarget(NodePath, true)?.FullName ?? NodePath : NodePath;
            var dir = Path.GetDirectoryName(node) ?? "";
            return OperatingSystem.IsWindows()
                ? Path.Combine(dir, "node_modules", "npm", "bin", "npm-cli.js")
                : Path.GetFullPath(Path.Combine(dir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"));
        }
    }

    public static string? FindOnPath(string file) =>
        (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Select(d => Path.Combine(d.Trim('"'), file)).FirstOrDefault(File.Exists);

    public async Task RunAsync(object job, Func<JsonElement, Task> onEvent, TimeSpan timeout, CancellationToken cancel)
    {
        if (!File.Exists(ScriptPath)) throw new WorkerException("找不到瀏覽器 worker，請先執行 scripts\\install.ps1");
        var jobFile = Path.Combine(storage.JobsDir, $"job-{Guid.NewGuid():N}.json");
        await File.WriteAllTextAsync(jobFile, JsonSerializer.Serialize(job, Json.Options), cancel);
        var start = new ProcessStartInfo(NodePath)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        start.ArgumentList.Add(ScriptPath);
        start.ArgumentList.Add(jobFile);
        using var process = new Process { StartInfo = start };
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(timeout);
        string? fatal = null; var done = false;
        var stderr = new StringBuilder();
        try
        {
            try { process.Start(); }
            catch (System.ComponentModel.Win32Exception) { throw new WorkerException("找不到 Node.js，請安裝 Node.js 22 LTS"); }
            var errors = Task.Run(async () =>
            {
                while (await process.StandardError.ReadLineAsync() is { } line) if (stderr.Length < 2000) stderr.AppendLine(line);
            });
            while (await process.StandardOutput.ReadLineAsync(limit.Token) is { } line)
            {
                if (!line.StartsWith('{')) continue;
                using var document = JsonDocument.Parse(line);
                var root = document.RootElement;
                var type = root.GetProperty("type").GetString();
                if (type == "done") done = true;
                else if (type == "fatal") fatal = root.GetProperty("message").GetString();
                else await onEvent(root.Clone());
            }
            await process.WaitForExitAsync(limit.Token);
            await errors;
            if (fatal is not null) throw new WorkerException(fatal);
            if (!done) throw new WorkerException($"Worker 異常結束：{stderr.ToString().Trim()}");
        }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested)
        {
            throw new WorkerException($"超過執行時間上限（{timeout.TotalMinutes:0.#} 分鐘）");
        }
        finally
        {
            try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            try { File.Delete(jobFile); } catch (IOException) { }
        }
    }
}
