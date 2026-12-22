# SessionShield

**Option A — Official Browser DevTools Policy Blocker & Session Guard**

SessionShield protects your accounts (Instagram, Gmail, Discord, X, etc.) on a shared Windows PC with two layers:

1. **SessionShield Desktop App (`setup.exe`)**
   - Password-protected dashboard (salted PBKDF2-SHA256 hash stored in `%ProgramData%\SessionShield\config.json`).
   - Applies the **official OS-level browser policy** (`DeveloperToolsAvailability = 2` for Chrome, Edge, Brave, Vivaldi, Opera, and `DisableDeveloperTools: true` for Firefox). This completely disables `F12`, `Ctrl+Shift+I/J/C`, right-click Inspect, **and** the DevTools menu option.
   - Optionally disables **Remote Debugging** (`RemoteDebuggingAllowed = 0`) to block `--remote-debugging-port` cookie theft.
   - **Emergency Panic Wipe** closes all browsers and deletes local session cookie databases for your Windows user profile.
   - Quick **Lock PC (`Win + L`)** button.

2. **SessionShield Guard Browser Extension (`SessionShield-Extension.zip`)**
   - Blocks `F12`, `Ctrl+Shift+I/J/C/K/M`, `Ctrl+U`, `Ctrl+S`, and right-click context menu on protected websites (or all sites).
   - PIN-protected lock screen overlay with optional auto-lock idle timer.
   - 1-click **Panic Wipe** to clear cookies for the current site or all protected domains.

## Quick Setup

1. Download **`setup.exe`** from the latest [GitHub Release](../../releases/latest) and run it (requires Administrator privileges).
2. Open **SessionShield**, create a Master Password, and click **Lock All Browsers**.
3. Restart your browser(s) for the policy to take effect.
4. Load the companion extension:
   - Click **Open Extension Folder** in SessionShield (or unzip `SessionShield-Extension.zip`).
   - Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
   - Enable **Developer mode** → click **Load unpacked** → select the `extension` folder.
