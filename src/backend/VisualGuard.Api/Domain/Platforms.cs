namespace VisualGuard.Api.Domain;

/// <summary>What kind of thing a project tests, and the sizes offered for it.</summary>
public static class Platforms
{
    public const string Web = "web", Windows = "windows", Electron = "electron", Android = "android", Ios = "ios";
    public static readonly string[] All = [Web, Windows, Electron, Android, Ios];
    public const string AppSource = "App";
}
