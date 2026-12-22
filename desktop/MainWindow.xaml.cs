using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using SessionShield.Models;
using SessionShield.Services;

namespace SessionShield;

public partial class MainWindow : Window
{
    private AppConfig _config;
    private bool _isSetupMode;
    private bool _suppressCheckEvent;

    public MainWindow()
    {
        InitializeComponent();
        _config = ConfigService.Load();
        ConfigureAuthScreen();
    }

    private void ConfigureAuthScreen()
    {
        _isSetupMode = !ConfigService.HasMasterPassword(_config);
        AuthPasswordBox.Clear();
        AuthConfirmBox.Clear();
        AuthErrorText.Text = string.Empty;

        if (_isSetupMode)
        {
            AuthTitleText.Text = "Welcome to SessionShield";
            AuthSubtitleText.Text = "Create a master password so nobody else can unlock DevTools policies.";
            ConfirmPasswordPanel.Visibility = Visibility.Visible;
            AuthSubmitButton.Content = "Set Password & Continue";
        }
        else
        {
            AuthTitleText.Text = "SessionShield Locked";
            AuthSubtitleText.Text = "Enter your master password to manage browser policies.";
            ConfirmPasswordPanel.Visibility = Visibility.Collapsed;
            AuthSubmitButton.Content = "Unlock Dashboard";
        }

        AuthOverlay.Visibility = Visibility.Visible;
        DashboardView.Visibility = Visibility.Collapsed;
        Loaded += (_, _) => AuthPasswordBox.Focus();
    }

    private void AuthPasswordBox_KeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
            AuthSubmitButton_Click(sender, e);
    }

    private void AuthSubmitButton_Click(object sender, RoutedEventArgs e)
    {
        string pw = AuthPasswordBox.Password;
        if (_isSetupMode)
        {
            if (pw.Length < 4)
            {
                AuthErrorText.Text = "Password must be at least 4 characters.";
                return;
            }
            if (pw != AuthConfirmBox.Password)
            {
                AuthErrorText.Text = "Passwords do not match.";
                return;
            }
            ConfigService.SetMasterPassword(_config, pw);
            ShowDashboard("Master password created.");
        }
        else
        {
            if (!ConfigService.VerifyMasterPassword(_config, pw))
            {
                AuthErrorText.Text = "Incorrect master password.";
                AuthPasswordBox.Clear();
                AuthPasswordBox.Focus();
                return;
            }
            ShowDashboard("Unlocked successfully.");
        }
    }

    private void ShowDashboard(string statusMessage)
    {
        AuthOverlay.Visibility = Visibility.Collapsed;
        DashboardView.Visibility = Visibility.Visible;

        _suppressCheckEvent = true;
        RemoteDebugCheckBox.IsChecked = _config.BlockRemoteDebugging;
        DisableIncognitoCheckBox.IsChecked = _config.DisableIncognito;
        DisableGuestCheckBox.IsChecked = _config.DisableGuestAndNewProfiles;
        BlockExtPageCheckBox.IsChecked = _config.BlockExtensionsPage;
        ForceInstallIdBox.Text = _config.ForceInstallExtensionId;
        _suppressCheckEvent = false;

        RefreshBrowserList();
        StatusText.Text = statusMessage;
    }

    private void SaveOptionsFromUi()
    {
        _config.BlockRemoteDebugging = RemoteDebugCheckBox.IsChecked == true;
        _config.DisableIncognito = DisableIncognitoCheckBox.IsChecked == true;
        _config.DisableGuestAndNewProfiles = DisableGuestCheckBox.IsChecked == true;
        _config.BlockExtensionsPage = BlockExtPageCheckBox.IsChecked == true;
        _config.ForceInstallExtensionId = ForceInstallIdBox.Text.Trim();
        ConfigService.Save(_config);
    }

    private void RefreshBrowserList()
    {
        BrowserListControl.ItemsSource = BrowserPolicyService.GetStatuses();
    }

    private void PolicyOption_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressCheckEvent) return;
        SaveOptionsFromUi();
        StatusText.Text = "Policy options saved. Click 'Lock All Browsers' to apply them.";
    }

    private void LockAllButton_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            SaveOptionsFromUi();
            BrowserPolicyService.SetAllBrowsersBlocked(true, _config);
            RefreshBrowserList();
            StatusText.Text = "Applied all hardening policies. Restart open browsers for changes to take effect.";
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to apply policy:\n{ex.Message}", "SessionShield", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void UnlockAllButton_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            SaveOptionsFromUi();
            BrowserPolicyService.SetAllBrowsersBlocked(false, _config);
            RefreshBrowserList();
            StatusText.Text = "Unlocked all browser policies. Restart open browsers for changes to take effect.";
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to remove policy:\n{ex.Message}", "SessionShield", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void ToggleBrowserButton_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string id) return;
        try
        {
            SaveOptionsFromUi();
            var statuses = BrowserPolicyService.GetStatuses();
            var target = statuses.FirstOrDefault(b => b.Id == id);
            if (target == null) return;

            bool newBlockedState = !target.IsDevToolsBlocked;
            BrowserPolicyService.SetBrowserBlocked(id, newBlockedState, _config);
            RefreshBrowserList();
            StatusText.Text = $"{target.Name}: {(newBlockedState ? "LOCKED" : "UNLOCKED")}. Restart {target.Name} to apply.";
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to update browser policy:\n{ex.Message}", "SessionShield", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void RestartBrowsersButton_Click(object sender, RoutedEventArgs e)
    {
        var result = MessageBox.Show(
            "This will close all open Chrome, Edge, Brave, Vivaldi, Opera, and Firefox windows so the new policy applies immediately.\n\nContinue?",
            "Restart Browsers",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (result != MessageBoxResult.Yes) return;
        int closed = PanicService.CloseAllBrowsers();
        StatusText.Text = $"Closed {closed} browser process(es). Reopen your browser to apply the policy.";
    }

    private void PanicWipeButton_Click(object sender, RoutedEventArgs e)
    {
        var result = MessageBox.Show(
            "WARNING: This will immediately close all browsers and delete their local cookie databases (logging you out of every site in those browsers).\n\nContinue?",
            "Confirm Panic Wipe",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (result != MessageBoxResult.Yes) return;

        var (closed, deleted) = PanicService.PanicWipeAllBrowserCookies();
        StatusText.Text = $"Panic Wipe complete: closed {closed} browser process(es) and deleted {deleted} cookie file(s).";
        MessageBox.Show(
            $"Panic Wipe complete.\n\nClosed browser processes: {closed}\nDeleted cookie files: {deleted}\n\nReminder: If your session ID was already copied, change your passwords and revoke active sessions from the website's security settings.",
            "SessionShield",
            MessageBoxButton.OK,
            MessageBoxImage.Information);
    }

    private void OpenExtensionFolderButton_Click(object sender, RoutedEventArgs e)
    {
        string baseDir = AppContext.BaseDirectory;
        string[] candidates =
        [
            Path.Combine(baseDir, "extension"),
            Path.GetFullPath(Path.Combine(baseDir, "..", "extension"))
        ];

        string? extPath = candidates.FirstOrDefault(Directory.Exists);
        if (extPath == null)
        {
            MessageBox.Show(
                "Extension folder was not found next to the app.\nDownload SessionShield-Extension.zip from the GitHub Releases page and extract it.",
                "Extension Not Found",
                MessageBoxButton.OK,
                MessageBoxImage.Information);
            return;
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = "explorer.exe",
            Arguments = $"\"{extPath}\"",
            UseShellExecute = true
        });
        StatusText.Text = $"Opened extension folder: {extPath}";
    }

    private void ChangePasswordButton_Click(object sender, RoutedEventArgs e)
    {
        string newPw = NewPasswordBox.Password;
        if (newPw.Length < 4)
        {
            StatusText.Text = "New password must be at least 4 characters.";
            return;
        }
        ConfigService.SetMasterPassword(_config, newPw);
        NewPasswordBox.Clear();
        StatusText.Text = "Master password updated.";
    }

    private void LockPcButton_Click(object sender, RoutedEventArgs e)
    {
        PanicService.LockWindowsNow();
    }

    private void LockAppButton_Click(object sender, RoutedEventArgs e)
    {
        ConfigureAuthScreen();
    }
}
