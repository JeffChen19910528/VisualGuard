using System.IO.Compression;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Security;

namespace VisualGuard.Api.Services;

public partial class BackupService(AppDb db, Storage storage)
{
    [GeneratedRegex(@"^backup-[0-9]{8}-[0-9]{6}-[0-9a-f]{4}\.zip$")] private static partial Regex Name();

    public IEnumerable<object> List() => new DirectoryInfo(storage.BackupsDir).GetFiles("backup-*.zip").OrderByDescending(f => f.LastWriteTimeUtc)
        .Select(f => new { name = f.Name, size = f.Length, createdAt = f.LastWriteTimeUtc });

    public async Task<string> CreateAsync()
    {
        var name = $"backup-{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid().ToString("N")[..4]}.zip";
        var temp = Path.Combine(storage.JobsDir, $"db-{Guid.NewGuid():N}.db");
        try
        {
            await CopyDatabaseAsync(db.Database.GetConnectionString()!, $"Data Source={temp};Pooling=False");
            using var zip = ZipFile.Open(Path.Combine(storage.BackupsDir, name), ZipArchiveMode.Create);
            zip.CreateEntryFromFile(temp, "visualguard.db");
            foreach (var kind in Storage.Kinds)
                foreach (var file in Directory.EnumerateFiles(storage.Root(kind), "*", SearchOption.AllDirectories))
                    zip.CreateEntryFromFile(file, $"{kind}/{Path.GetRelativePath(storage.Root(kind), file).Replace('\\', '/')}");
        }
        finally { File.Delete(temp); }
        return name;
    }

    public async Task RestoreAsync(string name)
    {
        if (!Name().IsMatch(name)) throw new ValidationException("不合法的備份名稱");
        var path = Path.Combine(storage.BackupsDir, name);
        if (!File.Exists(path)) throw new ValidationException("找不到備份");
        if (await db.TestRuns.AnyAsync(r => r.Status == "Queued" || r.Status == "Running")) throw new ValidationException("有測試正在執行，無法還原");

        var staging = Path.Combine(storage.JobsDir, $"restore-{Guid.NewGuid():N}");
        Directory.CreateDirectory(staging);
        try
        {
            using (var zip = ZipFile.OpenRead(path))
            {
                if (zip.Entries.Sum(e => e.Length) > 20L * 1024 * 1024 * 1024) throw new ValidationException("備份內容過大");
                foreach (var entry in zip.Entries.Where(e => e.Name.Length > 0))
                {
                    var target = PathGuard.Combine(staging, entry.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                    entry.ExtractToFile(target, true);
                }
            }
            var restored = Path.Combine(staging, "visualguard.db");
            if (!File.Exists(restored)) throw new ValidationException("備份中沒有資料庫");
            await CreateAsync(); // safety copy of the current state
            await CopyDatabaseAsync($"Data Source={restored};Mode=ReadOnly;Pooling=False", db.Database.GetConnectionString()!);
            db.ChangeTracker.Clear();
            await db.Database.MigrateAsync();
            storage.Apply(await SettingsStore.LoadAsync(db));
            foreach (var kind in Storage.Kinds) Storage.CopyTree(Path.Combine(staging, kind), storage.Root(kind));
        }
        finally { Directory.Delete(staging, true); }
    }

    private static async Task CopyDatabaseAsync(string from, string to)
    {
        await using var source = new SqliteConnection(from);
        await using var target = new SqliteConnection(to);
        await source.OpenAsync();
        await target.OpenAsync();
        source.BackupDatabase(target);
    }
}
