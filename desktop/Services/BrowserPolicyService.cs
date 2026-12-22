using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using SessionShield.Models;

namespace SessionShield.Services;

public static class BrowserPolicyService
{
    private record ChromiumBrowserSpec(string Id, string Name, string PolicyKey, string[] ExePaths);

    private static readonly ChromiumBrowserSpec[] ChromiumBrowsers =
    [
        new("chrome", "Google Chrome", @"SOFTWARE\Policies\Google\Chrome",
            [
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe")
            ]),
        new("edge", "Microsoft Edge", @"SOFTWARE\Policies\Microsoft\Edge",
            [
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe")
            ]),
        new("brave", "Brave", @"SOFTWARE\Policies\BraveSoftware\Brave",
            [
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"BraveSoftware\Brave-Browser\Application\brave.exe")
            ]),
        new("vivaldi", "Vivaldi", @"SOFTWARE\Policies\Vivaldi",
            [
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Vivaldi\Application\vivaldi.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Vivaldi\Application\vivaldi.exe")
            ]),
        new("opera", "Opera", @"SOFTWARE\Policies\Opera",
            [
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Opera\opera.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Opera\opera.exe")
            ])
    ];

    private static readonly string[] FirefoxPaths =
    [
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Mozilla Firefox"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Mozilla Firefox")
    ];

    public static List<BrowserStatus> GetStatuses()
    {
        var list = new List<BrowserStatus>();

        foreach (var b in ChromiumBrowsers)
        {
            bool installed = b.ExePaths.Any(File.Exists);
            bool devBlocked = IsRegistryDwordSet(b.PolicyKey, "DeveloperToolsAvailability", 2);
            bool debugBlocked = IsRegistryDwordSet(b.PolicyKey, "RemoteDebuggingAllowed", 0);

            list.Add(new BrowserStatus
            {
                Id = b.Id,
                Name = b.Name,
                IsInstalled = installed,
                IsDevToolsBlocked = devBlocked,
                IsRemoteDebuggingBlocked = debugBlocked
            });
        }

        string? ffDir = FirefoxPaths.FirstOrDefault(Directory.Exists);
        list.Add(new BrowserStatus
        {
            Id = "firefox",
            Name = "Mozilla Firefox",
            IsInstalled = ffDir != null,
            IsDevToolsBlocked = ffDir != null && IsFirefoxDevToolsBlocked(ffDir),
            IsRemoteDebuggingBlocked = false
        });

        return list;
    }

    public static void SetBrowserBlocked(string browserId, bool block, bool blockRemoteDebugging)
    {
        if (browserId == "firefox")
        {
            SetFirefoxDevToolsBlocked(block);
            return;
        }

        var spec = ChromiumBrowsers.FirstOrDefault(b => b.Id == browserId);
        if (spec == null) return;

        using RegistryKey key = Registry.LocalMachine.CreateSubKey(spec.PolicyKey, writable: true);
        if (block)
        {
            key.SetValue("DeveloperToolsAvailability", 2, RegistryValueKind.DWord);
            if (blockRemoteDebugging)
                key.SetValue("RemoteDebuggingAllowed", 0, RegistryValueKind.DWord);
            else
                key.DeleteValue("RemoteDebuggingAllowed", throwOnMissingValue: false);
        }
        else
        {
            key.DeleteValue("DeveloperToolsAvailability", throwOnMissingValue: false);
            key.DeleteValue("RemoteDebuggingAllowed", throwOnMissingValue: false);
        }
    }

    public static void SetAllBrowsersBlocked(bool block, bool blockRemoteDebugging)
    {
        foreach (var b in ChromiumBrowsers)
        {
            SetBrowserBlocked(b.Id, block, blockRemoteDebugging);
        }
        SetFirefoxDevToolsBlocked(block);
    }

    private static bool IsRegistryDwordSet(string subKey, string valueName, int expected)
    {
        try
        {
            using RegistryKey? key = Registry.LocalMachine.OpenSubKey(subKey, writable: false);
            if (key == null) return false;
            var val = key.GetValue(valueName);
            return val is int i && i == expected;
        }
        catch
        {
            return false;
        }
    }

    private static bool IsFirefoxDevToolsBlocked(string firefoxDir)
    {
        try
        {
            string policyFile = Path.Combine(firefoxDir, "distribution", "policies.json");
            if (!File.Exists(policyFile)) return false;
            var root = JsonNode.Parse(File.ReadAllText(policyFile));
            return root?["policies"]?["DisableDeveloperTools"]?.GetValue<bool>() == true;
        }
        catch
        {
            return false;
        }
    }

    private static void SetFirefoxDevToolsBlocked(bool block)
    {
        foreach (var dir in FirefoxPaths.Where(Directory.Exists))
        {
            string distDir = Path.Combine(dir, "distribution");
            string policyFile = Path.Combine(distDir, "policies.json");
            Directory.CreateDirectory(distDir);

            JsonObject root;
            if (File.Exists(policyFile))
            {
                try
                {
                    root = JsonNode.Parse(File.ReadAllText(policyFile))?.AsObject() ?? new JsonObject();
                }
                catch
                {
                    root = new JsonObject();
                }
            }
            else
            {
                root = new JsonObject();
            }

            if (root["policies"] is not JsonObject policies)
            {
                policies = new JsonObject();
                root["policies"] = policies;
            }

            if (block)
                policies["DisableDeveloperTools"] = true;
            else
                policies.Remove("DisableDeveloperTools");

            File.WriteAllText(policyFile, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        }
    }
}
