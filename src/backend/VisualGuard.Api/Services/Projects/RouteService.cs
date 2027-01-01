using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;

namespace VisualGuard.Api.Services;

public record RouteInput(string? Path, bool? Enabled);

/// <summary>A project's route list as the user edits it; a path appears once per project.</summary>
public class RouteService(AppDb db)
{
    public Task<List<SiteRoute>> ListAsync(int projectId) =>
        db.Routes.Where(r => r.ProjectId == projectId).OrderBy(r => r.Path).ToListAsync();

    /// <summary>Returns null when the project already has the path.</summary>
    public async Task<SiteRoute?> AddAsync(int projectId, string? input)
    {
        var path = RoutePaths.Clean(input);
        if (await db.Routes.AnyAsync(r => r.ProjectId == projectId && r.Path == path)) return null;
        var route = new SiteRoute { ProjectId = projectId, Path = path, Source = "Manual" };
        db.Routes.Add(route);
        await db.SaveChangesAsync();
        return route;
    }

    /// <summary>Returns false, saving nothing, when the new path belongs to another route.</summary>
    public async Task<bool> UpdateAsync(SiteRoute route, RouteInput input)
    {
        if (input.Path is not null) { route.Path = RoutePaths.Clean(input.Path); route.Dynamic = false; }
        if (input.Enabled is { } enabled) route.Enabled = enabled;
        if (await db.Routes.AnyAsync(r => r.Id != route.Id && r.ProjectId == route.ProjectId && r.Path == route.Path)) return false;
        await db.SaveChangesAsync();
        return true;
    }

    public async Task<bool> DeleteAsync(int id) => await db.Routes.Where(r => r.Id == id).ExecuteDeleteAsync() > 0;
}
