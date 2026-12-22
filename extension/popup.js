const els = {
  statusBadge: document.getElementById("statusBadge"),
  toggleEnabled: document.getElementById("toggleEnabled"),
  toggleContextMenu: document.getElementById("toggleContextMenu"),
  blockMode: document.getElementById("blockMode"),
  pinInput: document.getElementById("pinInput"),
  savePinBtn: document.getElementById("savePinBtn"),
  autoLockInput: document.getElementById("autoLockInput"),
  lockBtn: document.getElementById("lockBtn"),
  domainInput: document.getElementById("domainInput"),
  addDomainBtn: document.getElementById("addDomainBtn"),
  domainList: document.getElementById("domainList"),
  wipeCurrentBtn: document.getElementById("wipeCurrentBtn"),
  wipeAllBtn: document.getElementById("wipeAllBtn"),
  statusMsg: document.getElementById("statusMsg")
};

let currentSettings = null;

function setStatus(msg, isError = false) {
  els.statusMsg.textContent = msg;
  els.statusMsg.style.color = isError ? "#f87171" : "#34d399";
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

function render(settings) {
  currentSettings = settings;
  els.toggleEnabled.checked = Boolean(settings.enabled);
  els.toggleContextMenu.checked = Boolean(settings.blockContextMenu);
  els.blockMode.value = settings.blockMode || "listed";
  els.autoLockInput.value = settings.autoLockMinutes ?? 10;

  if (settings.enabled) {
    els.statusBadge.textContent = settings.locked ? "LOCKED" : "ACTIVE";
    els.statusBadge.className = "badge active";
  } else {
    els.statusBadge.textContent = "PAUSED";
    els.statusBadge.className = "badge paused";
  }

  els.pinInput.placeholder = settings.hasPin ? "Change PIN (4+ chars)" : "Set PIN (4+ chars)";

  els.domainList.innerHTML = "";
  for (const domain of settings.protectedDomains || []) {
    const li = document.createElement("li");
    li.className = "domain-chip";
    const span = document.createElement("span");
    span.textContent = domain;
    const btn = document.createElement("button");
    btn.textContent = "×";
    btn.title = "Remove domain";
    btn.addEventListener("click", () => {
      const updated = (currentSettings.protectedDomains || []).filter((d) => d !== domain);
      updateSettings({ protectedDomains: updated });
    });
    li.appendChild(span);
    li.appendChild(btn);
    els.domainList.appendChild(li);
  }
}

function loadSettings() {
  chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (res) => {
    if (res && res.ok) render(res.settings);
  });
}

function updateSettings(patch) {
  chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", patch }, (res) => {
    if (res && res.ok) render(res.settings);
  });
}

els.toggleEnabled.addEventListener("change", () => {
  updateSettings({ enabled: els.toggleEnabled.checked });
});

els.toggleContextMenu.addEventListener("change", () => {
  updateSettings({ blockContextMenu: els.toggleContextMenu.checked });
});

els.blockMode.addEventListener("change", () => {
  updateSettings({ blockMode: els.blockMode.value });
});

els.autoLockInput.addEventListener("change", () => {
  const val = Math.max(0, Math.min(240, parseInt(els.autoLockInput.value, 10) || 0));
  updateSettings({ autoLockMinutes: val });
  setStatus(val === 0 ? "Auto-lock disabled." : `Auto-lock set to ${val} min.`);
});

els.savePinBtn.addEventListener("click", () => {
  const pin = els.pinInput.value.trim();
  if (pin.length < 4) {
    setStatus("PIN must be at least 4 characters.", true);
    return;
  }
  chrome.runtime.sendMessage({ type: "SET_PIN", pin }, (res) => {
    if (res && res.ok) {
      els.pinInput.value = "";
      setStatus("PIN saved.");
      loadSettings();
    } else {
      setStatus((res && res.error) || "Failed to save PIN.", true);
    }
  });
});

els.lockBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "LOCK_NOW" }, (res) => {
    if (res && res.ok) {
      setStatus("Protected sites locked.");
      loadSettings();
    } else {
      setStatus((res && res.error) || "Set a PIN first.", true);
    }
  });
});

els.addDomainBtn.addEventListener("click", () => {
  const domain = normalizeDomain(els.domainInput.value);
  if (!domain || !domain.includes(".")) {
    setStatus("Enter a valid domain (e.g. instagram.com).", true);
    return;
  }
  const existing = currentSettings.protectedDomains || [];
  if (existing.includes(domain)) {
    setStatus("Domain already listed.", true);
    return;
  }
  updateSettings({ protectedDomains: [...existing, domain] });
  els.domainInput.value = "";
  setStatus(`Added ${domain}`);
});

els.wipeCurrentBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith("http")) {
    setStatus("Open a website tab first.", true);
    return;
  }
  const host = normalizeDomain(new URL(tab.url).hostname);
  chrome.runtime.sendMessage({ type: "PANIC_WIPE", domains: [host] }, (res) => {
    if (res && res.ok) {
      setStatus(`Wiped ${res.removed} cookie(s) for ${host}.`);
    } else {
      setStatus((res && res.error) || "Wipe failed.", true);
    }
  });
});

els.wipeAllBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "PANIC_WIPE" }, (res) => {
    if (res && res.ok) {
      setStatus(`Wiped ${res.removed} cookie(s) across protected sites.`);
      loadSettings();
    } else {
      setStatus((res && res.error) || "Wipe failed.", true);
    }
  });
});

loadSettings();
