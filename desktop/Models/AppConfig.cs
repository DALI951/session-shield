namespace SessionShield.Models;

public class AppConfig
{
    public string PasswordHash { get; set; } = string.Empty;
    public string PasswordSalt { get; set; } = string.Empty;
    public bool BlockRemoteDebugging { get; set; } = true;
    public bool BlockExtensionsPage { get; set; } = false;
    public bool DisableIncognito { get; set; } = true;
    public bool DisableGuestAndNewProfiles { get; set; } = true;
    public string ForceInstallExtensionId { get; set; } = string.Empty;
}

public class BrowserStatus
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsInstalled { get; set; }
    public bool IsDevToolsBlocked { get; set; }
    public bool IsRemoteDebuggingBlocked { get; set; }
    public string StatusText => !IsInstalled ? "Not Installed" : IsDevToolsBlocked ? "LOCKED" : "ALLOWED";
    public string StatusColor => !IsInstalled ? "#64748B" : IsDevToolsBlocked ? "#34D399" : "#F59E0B";
    public string ButtonText => IsDevToolsBlocked ? "Unlock" : "Lock";
}
