using VisualGuard.Api.Data;
using VisualGuard.Api.Domain;
using VisualGuard.Api.Security;
using VisualGuard.Api.Services;
using Xunit;

namespace VisualGuard.Tests;

/// <summary>Testing an application executes it, so its target definition is a security boundary.</summary>
public sealed class AppTargetTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("vg-app-").FullName;
    private string Data => Path.Combine(_dir, "data");
    public void Dispose() => Directory.Delete(_dir, true);

    private Project Apply(string platform, string? path = null, string? id = null, string? device = null, bool approved = true, bool authorized = true, string? appium = null)
    {
        var project = new Project { Name = "t", Platform = platform, AuthorizationConfirmed = authorized };
        var input = new ProjectInput("t", null, null, null, null, null, false, false, authorized, null, null, approved,
            null, null, null, null, false, null, null, null, null, platform, path, id, device, appium);
        AppTargetRules.Apply(project, input, Data);
        return project;
    }

    private string Touch(params string[] parts)
    {
        var path = Path.Combine([_dir, .. parts]);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, "");
        return path;
    }

    [Fact]
    public void Running_an_application_needs_authorization_and_approval()
    {
        var folder = Path.GetDirectoryName(Touch("app", "package.json"))!;
        Assert.Throws<ValidationException>(() => Apply(Platforms.Electron, folder, approved: false));
        Assert.Throws<ValidationException>(() => Apply(Platforms.Electron, folder, authorized: false));
        Assert.True(Apply(Platforms.Electron, folder).StartApproved);
    }

    [Theory]
    [InlineData("relative/app")]
    [InlineData(@"\\server\share\app.exe")]
    [InlineData("//server/share/app")]
    [InlineData("")]
    public void Only_local_absolute_paths_are_accepted(string path) =>
        Assert.Throws<ValidationException>(() => Apply(Platforms.Electron, path));

    [Fact]
    public void A_program_inside_the_data_folder_is_refused() =>
        Assert.Throws<ValidationException>(() => Apply(Platforms.Electron, Touch("data", "app.exe")));

    [Theory]
    [InlineData("com.example.app", true)]
    [InlineData("com.example.app/.MainActivity", true)]
    [InlineData("com.example.app; rm -rf /", false)]
    [InlineData("com.example.app$(reboot)", false)]
    [InlineData("app", false)]
    public void Android_package_names_cannot_carry_shell_syntax(string id, bool valid)
    {
        if (valid) Assert.Equal(id, Apply(Platforms.Android, id: id).AppId);
        else Assert.Throws<ValidationException>(() => Apply(Platforms.Android, id: id));
    }

    [Fact]
    public void A_device_serial_cannot_look_like_an_argument_list() =>
        Assert.Throws<ValidationException>(() => Apply(Platforms.Android, id: "com.example.app", device: "emulator -e x"));

    [Fact]
    public void Platforms_are_limited_to_the_operating_systems_that_can_run_them()
    {
        var exe = Touch("app", "demo.exe");
        if (OperatingSystem.IsWindows()) Assert.Equal(exe, Apply(Platforms.Windows, exe).AppPath);
        else Assert.Throws<ValidationException>(() => Apply(Platforms.Windows, exe));
        if (!OperatingSystem.IsMacOS()) Assert.Throws<ValidationException>(() => Apply(Platforms.Ios, id: "com.example.app"));
        else Assert.Throws<ValidationException>(() => Apply(Platforms.Ios, id: "com.example.app", appium: "http://example.com:4723"));
    }
}
