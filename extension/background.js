const DEFAULT_SETTINGS = {
  enabled: true,
  blockMode: "listed", // "listed" | "all"
  blockContextMenu: true,
  blockViewSource: true,
  blockSavePage: true,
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

async function getSettings() {
  const data = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...data };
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

  // Reload open tabs on wiped domains so sessions drop immediately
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
  }
  const settings = await getSettings();
  await resetAutoLockAlarm(settings.autoLockMinutes);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "autoLock") return;
  const settings = await getSettings();
  if (settings.pinHash && !settings.locked) {
    await chrome.storage.local.set({ locked: true });
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "SessionShield Guard",
      message: "Protected sites have been auto-locked."
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === "GET_SETTINGS") {
        const settings = await getSettings();
        sendResponse({ ok: true, settings: { ...settings, hasPin: !!settings.pinHash, pinHash: undefined } });
        return;
      }

      if (message.type === "UPDATE_SETTINGS") {
        const patch = { ...(message.patch || {}) };
        delete patch.pinHash;
        await chrome.storage.local.set(patch);
        if (typeof patch.autoLockMinutes === "number") {
          await resetAutoLockAlarm(patch.autoLockMinutes);
        }
        const settings = await getSettings();
        sendResponse({ ok: true, settings: { ...settings, hasPin: !!settings.pinHash, pinHash: undefined } });
        return;
      }

      if (message.type === "SET_PIN") {
        const newPin = String(message.pin || "").trim();
        if (newPin.length < 4) {
          sendResponse({ ok: false, error: "PIN must be at least 4 characters." });
          return;
        }
        const settings = await getSettings();
        if (settings.pinHash && message.currentPin !== undefined) {
          const check = await hashPin(String(message.currentPin || "").trim());
          if (check !== settings.pinHash) {
            sendResponse({ ok: false, error: "Current PIN is incorrect." });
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
        const check = await hashPin(String(message.pin || "").trim());
        if (check === settings.pinHash) {
          await chrome.storage.local.set({ locked: false });
          await resetAutoLockAlarm(settings.autoLockMinutes);
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: "Wrong PIN." });
        }
        return;
      }

      if (message.type === "LOCK_NOW") {
        const settings = await getSettings();
        if (!settings.pinHash) {
          sendResponse({ ok: false, error: "Set a PIN first before locking." });
          return;
        }
        await chrome.storage.local.set({ locked: true });
        sendResponse({ ok: true });
        return;
      }

      if (message.type === "PANIC_WIPE") {
        const settings = await getSettings();
        const targets = Array.isArray(message.domains) && message.domains.length > 0
          ? message.domains
          : settings.protectedDomains;
        const removed = await wipeCookiesForDomains(targets);
        if (settings.pinHash) {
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
