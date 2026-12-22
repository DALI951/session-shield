const DEFAULT_SETTINGS = {
  enabled: true,
  blockMode: "listed", // "listed" | "all"
  blockContextMenu: true,
  blockViewSource: true,
  blockSavePage: true,
  lockExtensionsPage: true,
  locked: false,
  pinHash: "",
  autoLockMinutes: 10,
  protectedDomains: [
    "instagram.com",
    "facebook.com",
    "messenger.com",
    "discord.com",
    "mail.google.com",
    "x.com",
    "twitter.com",
    "whatsapp.com",
    "tiktok.com"
  ]
};

const BLOCKED_EXTENSION_PAGE_PREFIXES = [
  "chrome://extensions",
  "edge://extensions",
  "brave://extensions",
  "opera://extensions",
  "vivaldi://extensions",
  "about:addons"
];

let extensionsPageUnlockedUntil = 0;

async function getSettings() {
  const data = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...data };
}

function publicSettings(settings) {
  return {
    enabled: Boolean(settings.enabled),
    blockMode: settings.blockMode || "listed",
    blockContextMenu: Boolean(settings.blockContextMenu),
    blockViewSource: Boolean(settings.blockViewSource),
    blockSavePage: Boolean(settings.blockSavePage),
    lockExtensionsPage: settings.lockExtensionsPage !== false,
    locked: Boolean(settings.locked),
    autoLockMinutes: settings.autoLockMinutes ?? 10,
    protectedDomains: Array.isArray(settings.protectedDomains) ? settings.protectedDomains : [],
    hasPin: Boolean(settings.pinHash)
  };
}

function normalizeDomain(input) {
  return (input || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split(":")[0];
}

function domainMatches(hostname, domain) {
  const h = normalizeDomain(hostname);
  const d = normalizeDomain(domain);
  if (!h || !d) return false;
  return h === d || h.endsWith("." + d);
}

async function hashPin(pin) {
  const enc = new TextEncoder().encode("sessionshield::" + pin);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyPin(settings, rawPin) {
  if (!settings.pinHash) return true;
  const candidate = String(rawPin || "").trim();
  if (!candidate) return false;
  const hashed = await hashPin(candidate);
  return hashed === settings.pinHash;
}

function isExtensionsPageUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return BLOCKED_EXTENSION_PAGE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

async function guardExtensionsTab(tabId, url) {
  if (!tabId || !isExtensionsPageUrl(url)) return;
  const settings = await getSettings();
  if (!settings.pinHash || !settings.lockExtensionsPage) return;
  if (Date.now() < extensionsPageUnlockedUntil) return;

  const lockUrl = chrome.runtime.getURL("locked.html") + "?target=" + encodeURIComponent(url);
  try {
    await chrome.tabs.update(tabId, { url: lockUrl });
  } catch (_) {
    // Ignore if tab closed mid-navigation
  }
}

async function wipeCookiesForDomains(domains) {
  const normalized = domains.map(normalizeDomain).filter(Boolean);
  const allCookies = await chrome.cookies.getAll({});
  let removedCount = 0;

  for (const cookie of allCookies) {
    const cookieDomain = cookie.domain.replace(/^\./, "");
    const matches = normalized.some((d) => domainMatches(cookieDomain, d));
    if (!matches) continue;

    const protocol = cookie.secure ? "https://" : "http://";
    const url = `${protocol}${cookieDomain}${cookie.path || "/"}`;
    try {
      await chrome.cookies.remove({
        url,
        name: cookie.name,
        storeId: cookie.storeId
      });
      removedCount++;
    } catch (_) {
      // Ignore unremovable cookies
    }
  }

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url || !tab.id) continue;
    try {
      const host = new URL(tab.url).hostname;
      if (normalized.some((d) => domainMatches(host, d))) {
        await chrome.tabs.reload(tab.id, { bypassCache: true });
      }
    } catch (_) {
      // Ignore internal pages
    }
  }

  return removedCount;
}

async function resetAutoLockAlarm(minutes) {
  await chrome.alarms.clear("autoLock");
  if (minutes > 0) {
    chrome.alarms.create("autoLock", { delayInMinutes: minutes });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
  if (Object.keys(current).length === 0) {
    await chrome.storage.local.set(DEFAULT_SETTINGS);
  } else if (current.lockExtensionsPage === undefined) {
    await chrome.storage.local.set({ lockExtensionsPage: true });
  }
  const settings = await getSettings();
  await resetAutoLockAlarm(settings.autoLockMinutes);
});

chrome.tabs.onCreated.addListener((tab) => {
  const url = tab.pendingUrl || tab.url;
  if (url) guardExtensionsTab(tab.id, url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab.url;
  if (url) guardExtensionsTab(tabId, url);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "autoLock") return;
  const settings = await getSettings();
  if (settings.pinHash && !settings.locked) {
    await chrome.storage.local.set({ locked: true });
    extensionsPageUnlockedUntil = 0;
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "SessionShield Guard",
      message: "Protected sites and Extensions page have been auto-locked."
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === "GET_SETTINGS") {
        const settings = await getSettings();
        sendResponse({ ok: true, settings: publicSettings(settings) });
        return;
      }

      if (message.type === "VERIFY_PIN") {
        const settings = await getSettings();
        if (!settings.pinHash) {
          sendResponse({ ok: true });
          return;
        }
        const valid = await verifyPin(settings, message.pin);
        sendResponse(valid ? { ok: true } : { ok: false, error: "Incorrect PIN." });
        return;
      }

      if (message.type === "UPDATE_SETTINGS") {
        const settings = await getSettings();
        if (settings.pinHash) {
          const valid = await verifyPin(settings, message.adminPin);
          if (!valid) {
            sendResponse({ ok: false, error: "PIN required to change settings." });
            return;
          }
        }
        const patch = { ...(message.patch || {}) };
        delete patch.pinHash;
        delete patch.hasPin;
        await chrome.storage.local.set(patch);
        if (typeof patch.autoLockMinutes === "number") {
          await resetAutoLockAlarm(patch.autoLockMinutes);
        }
        if (patch.lockExtensionsPage === true) {
          extensionsPageUnlockedUntil = 0;
        }
        const updated = await getSettings();
        sendResponse({ ok: true, settings: publicSettings(updated) });
        return;
      }

      if (message.type === "SET_PIN") {
        const settings = await getSettings();
        const newPin = String(message.pin || "").trim();
        if (newPin.length < 4) {
          sendResponse({ ok: false, error: "New PIN must be at least 4 characters." });
          return;
        }
        // STRICT FIX: Whenever a PIN already exists, currentPin is ALWAYS required and verified.
        if (settings.pinHash) {
          const currentOk = await verifyPin(settings, message.currentPin);
          if (!currentOk) {
            sendResponse({ ok: false, error: "Current PIN is required and must match." });
            return;
          }
        }
        const pinHash = await hashPin(newPin);
        await chrome.storage.local.set({ pinHash });
        await resetAutoLockAlarm(settings.autoLockMinutes);
        sendResponse({ ok: true });
        return;
      }

      if (message.type === "VERIFY_PIN_UNLOCK") {
        const settings = await getSettings();
        if (!settings.pinHash) {
          await chrome.storage.local.set({ locked: false });
          sendResponse({ ok: true });
          return;
        }
        const valid = await verifyPin(settings, message.pin);
        if (valid) {
          await chrome.storage.local.set({ locked: false });
          await resetAutoLockAlarm(settings.autoLockMinutes);
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: "Wrong PIN." });
        }
        return;
      }

      if (message.type === "UNLOCK_EXTENSIONS_PAGE") {
        const settings = await getSettings();
        if (!settings.pinHash) {
          extensionsPageUnlockedUntil = Date.now() + 5 * 60 * 1000;
          sendResponse({ ok: true });
          return;
        }
        const valid = await verifyPin(settings, message.pin);
        if (!valid) {
          sendResponse({ ok: false, error: "Incorrect PIN." });
          return;
        }
        extensionsPageUnlockedUntil = Date.now() + 5 * 60 * 1000;
        sendResponse({ ok: true });
        return;
      }

      if (message.type === "LOCK_NOW") {
        const settings = await getSettings();
        if (!settings.pinHash) {
          sendResponse({ ok: false, error: "Set a PIN first before locking." });
          return;
        }
        extensionsPageUnlockedUntil = 0;
        await chrome.storage.local.set({ locked: true });
        sendResponse({ ok: true });
        return;
      }

      if (message.type === "PANIC_WIPE") {
        const settings = await getSettings();
        if (settings.pinHash) {
          const valid = await verifyPin(settings, message.adminPin);
          if (!valid) {
            sendResponse({ ok: false, error: "PIN required for Panic Wipe." });
            return;
          }
        }
        const targets = Array.isArray(message.domains) && message.domains.length > 0
          ? message.domains
          : settings.protectedDomains;
        const removed = await wipeCookiesForDomains(targets);
        if (settings.pinHash) {
          extensionsPageUnlockedUntil = 0;
          await chrome.storage.local.set({ locked: true });
        }
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "SessionShield Panic Wipe Complete",
          message: `Removed ${removed} cookie(s) across ${targets.length} domain(s).`
        });
        sendResponse({ ok: true, removed });
        return;
      }

      if (message.type === "USER_ACTIVITY") {
        const settings = await getSettings();
        if (!settings.locked && settings.pinHash && settings.autoLockMinutes > 0) {
          await resetAutoLockAlarm(settings.autoLockMinutes);
        }
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: "Unknown message type." });
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();
  return true;
});
