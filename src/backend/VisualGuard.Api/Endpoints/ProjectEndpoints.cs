using Microsoft.EntityFrameworkCore;
using VisualGuard.Api.Data;
using VisualGuard.Api.Services;

namespace VisualGuard.Api.Endpoints;

public record RouteInput(string? Path, bool? Enabled);

/// <summary>HTTP surface only: look up, delegate to a service, shape the response.</summary>
public static class ProjectEndpoints
{
    public static void MapProjects(this IEndpointRouteBuilder api)
    {
        api.MapGet("/projects", async (ProjectService projects) => await projects.OverviewAsync());
        api.MapGet("/projects/{id:int}", async (int id, AppDb db) => await db.Projects.FindAsync(id) is { } p ? Results.Ok(p) : Results.NotFound());
        api.MapPost("/projects", async (ProjectInput input, ProjectService projects) =>
        {
            var project = await projects.CreateAsync(input);
            return Results.Created($"/api/projects/{project.Id}", project);
        });
        api.MapPut("/projects/{id:int}", async (int id, ProjectInput input, AppDb db, ProjectService projects) =>
        {
            var project = await db.Projects.FindAsync(id);
            if (project is null) return Results.NotFound();
            await projects.UpdateAsync(project, input);
            return Results.Ok(project);
        });
        api.MapDelete("/projects/{id:int}", async (int id, AppDb db, ProjectService projects) =>
        {
            var project = await db.Projects.FindAsync(id);
            if (project is null) return Results.NotFound();
            if (await projects.HasActiveRunAsync(id)) return Results.Conflict(new { error = "請先停止此專案正在執行的測試" });
            await projects.DeleteAsync(project);
            return Results.NoContent();
        });

        api.MapPost("/projects/{id:int}/scan", async (int id, AppDb db, ScanService scans) =>
            await db.Projects.FindAsync(id) is { } p ? Results.Ok(await scans.ScanAsync(p)) : Results.NotFound());
        api.MapGet("/projects/{id:int}/scans", async (int id, AppDb db) => await db.ProjectScans.Where(s => s.ProjectId == id).OrderByDescending(s => s.Id).Take(20).ToListAsync());

        MapSiteRoutes(api);
    }

    private static void MapSiteRoutes(IEndpointRouteBuilder api)
    {
        api.MapGet("/projects/{id:int}/routes", async (int id, AppDb db) => await db.Routes.Where(r => r.ProjectId == id).OrderBy(r => r.Path).ToListAsync());
        api.MapPost("/projects/{id:int}/routes", async (int id, RouteInput input, AppDb db) =>
        {
            if (await db.Projects.FindAsync(id) is null) return Results.NotFound();
            var path = RoutePaths.Clean(input.Path);
            if (await db.Routes.AnyAsync(r => r.ProjectId == id && r.Path == path)) return Results.Conflict(new { error = "路由已存在" });
            var route = new SiteRoute { ProjectId = id, Path = path, Source = "Manual" };
            db.Routes.Add(route);
            await db.SaveChangesAsync();
            return Results.Ok(route);
        });
        api.MapPut("/routes/{id:int}", async (int id, RouteInput input, AppDb db) =>
        {
            var route = await db.Routes.FindAsync(id);
            if (route is null) return Results.NotFound();
            if (input.Path is not null) { route.Path = RoutePaths.Clean(input.Path); route.Dynamic = false; }
            if (input.Enabled is { } enabled) route.Enabled = enabled;
            if (await db.Routes.AnyAsync(r => r.Id != id && r.ProjectId == route.ProjectId && r.Path == route.Path)) return Results.Conflict(new { error = "路由已存在" });
            await db.SaveChangesAsync();
            return Results.Ok(route);
        });
        api.MapDelete("/routes/{id:int}", async (int id, AppDb db) =>
            await db.Routes.Where(r => r.Id == id).ExecuteDeleteAsync() > 0 ? Results.NoContent() : Results.NotFound());
    }
}
