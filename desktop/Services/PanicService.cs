using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace SessionShield.Services;

public static class PanicService
{
    private static readonly string[] BrowserProcessNames =
    [
        "chrome", "msedge", "brave", "vivaldi", "opera", "firefox"
    ];

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool LockWorkStation();

    public static void LockWindowsNow()
    {
        LockWorkStation();
    }

    public static int CloseAllBrowsers()
    {
        int closed = 0;
        foreach (var name in BrowserProcessNames)
        {
            try
            {
                foreach (var proc in Process.GetProcessesByName(name))
                {
                    try
                    {
                        proc.Kill(entireProcessTree: true);
                        proc.WaitForExit(1500);
                        closed++;
                    }
                    catch
                    {
                        // Ignore protected/exiting processes
                    }
                }
            }
            catch
            {
                // Ignore
            }
        }
        return closed;
    }

    public static (int ClosedProcesses, int DeletedCookieFiles) PanicWipeAllBrowserCookies()
    {
        int closed = CloseAllBrowsers();
        int deleted = 0;

        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

        string[] profileRoots =
        [
            Path.Combine(localAppData, @"Google\Chrome\User Data"),
            Path.Combine(localAppData, @"Microsoft\Edge\User Data"),
            Path.Combine(localAppData, @"BraveSoftware\Brave-Browser\User Data"),
            Path.Combine(localAppData, @"Vivaldi\User Data"),
            Path.Combine(appData, @"Opera Software\Opera Stable"),
            Path.Combine(appData, @"Mozilla\Firefox\Profiles")
        ];

        string[] targetNames = ["Cookies", "Cookies-journal", "cookies.sqlite", "cookies.sqlite-wal", "cookies.sqlite-shm"];

        foreach (var root in profileRoots.Where(Directory.Exists))
        {
            try
            {
                foreach (var file in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories))
                {
                    string fileName = Path.GetFileName(file);
                    if (!targetNames.Contains(fileName, StringComparer.OrdinalIgnoreCase)) continue;
                    try
                    {
                        File.Delete(file);
                        deleted++;
                    }
                    catch
                    {
                        // File may still be locked
                    }
                }
            }
            catch
            {
                // Skip inaccessible directories
            }
        }

        return (closed, deleted);
    }
}
