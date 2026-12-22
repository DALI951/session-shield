const els = {
  statusBadge: document.getElementById("statusBadge"),
  pinGate: document.getElementById("pinGate"),
  gateForm: document.getElementById("gateForm"),
  gatePinInput: document.getElementById("gatePinInput"),
  gateErr: document.getElementById("gateErr"),
  quickLockSitesBtn: document.getElementById("quickLockSitesBtn"),
  mainPanel: document.getElementById("mainPanel"),
  toggleEnabled: document.getElementById("toggleEnabled"),
  toggleContextMenu: document.getElementById("toggleContextMenu"),
  toggleLockExtPage: document.getElementById("toggleLockExtPage"),
  blockMode: document.getElementById("blockMode"),
  currentPinWrap: document.getElementById("currentPinWrap"),
  currentPinInput: document.getElementById("currentPinInput"),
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
let activeAdminPin = "";

function setStatus(msg, isError = false) {
  els.statusMsg.textContent = msg;
  els.statusMsg.className = isError ? "status-msg error" : "status-msg";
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

function showGate() {
  els.pinGate.classList.remove("hidden");
  els.mainPanel.classList.add("hidden");
  els.gateErr.textContent = "";
  setTimeout(() => els.gatePinInput.focus(), 40);
}

function showMain() {
  els.pinGate.classList.add("hidden");
  els.mainPanel.classList.remove("hidden");
}

function render(settings) {
  currentSettings = settings;
  els.toggleEnabled.checked = Boolean(settings.enabled);
  els.toggleContextMenu.checked = Boolean(settings.blockContextMenu);
  els.toggleLockExtPage.checked = settings.lockExtensionsPage !== false;
  els.blockMode.value = settings.blockMode || "listed";
  els.autoLockInput.value = settings.autoLockMinutes ?? 10;

  if (settings.enabled) {
    els.statusBadge.textContent = settings.locked ? "LOCKED" : "ACTIVE";
    els.statusBadge.className = "badge active";
  } else {
    els.statusBadge.textContent = "PAUSED";
    els.statusBadge.className = "badge paused";
  }

  if (settings.hasPin) {
    els.currentPinWrap.classList.remove("hidden");
    els.pinInput.placeholder = "New PIN (4+ chars)";
    if (!activeAdminPin) {
      showGate();
    } else {
      showMain();
    }
  } else {
    els.currentPinWrap.classList.add("hidden");
    els.pinInput.placeholder = "Set PIN (4+ chars)";
    showMain();
  }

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

function updateSettings(patch, successMsg = "") {
  chrome.runtime.sendMessage(
    { type: "UPDATE_SETTINGS", patch, adminPin: activeAdminPin },
    (res) => {
      if (res && res.ok) {
        render(res.settings);
        if (successMsg) setStatus(successMsg);
      } else {
        setStatus((res && res.error) || "Failed to update settings.", true);
        loadSettings();
      }
    }
  );
}

els.gateForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const pin = els.gatePinInput.value.trim();
  if (!pin) {
    els.gateErr.textContent = "Enter your PIN.";
    return;
  }
  chrome.runtime.sendMessage({ type: "VERIFY_PIN", pin }, (res) => {
    if (res && res.ok) {
      activeAdminPin = pin;
      els.gatePinInput.value = "";
      els.gateErr.textContent = "";
      showMain();
      setStatus("Settings unlocked.");
    } else {
      els.gateErr.textContent = (res && res.error) || "Incorrect PIN.";
      els.gatePinInput.value = "";
      els.gatePinInput.focus();
    }
  });
});

els.quickLockSitesBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "LOCK_NOW" }, (res) => {
    if (res && res.ok) {
      setStatus("Protected sites locked.");
      loadSettings();
    } else {
      els.gateErr.textContent = (res && res.error) || "Failed to lock.";
    }
  });
});

els.toggleEnabled.addEventListener("change", () => {
  updateSettings({ enabled: els.toggleEnabled.checked });
});

els.toggleContextMenu.addEventListener("change", () => {
  updateSettings({ blockContextMenu: els.toggleContextMenu.checked });
});

els.toggleLockExtPage.addEventListener("change", () => {
  updateSettings(
    { lockExtensionsPage: els.toggleLockExtPage.checked },
    els.toggleLockExtPage.checked
      ? "Extensions page locked behind PIN."
      : "Extensions page lock disabled."
  );
});

els.blockMode.addEventListener("change", () => {
  updateSettings({ blockMode: els.blockMode.value });
});

els.autoLockInput.addEventListener("change", () => {
  const val = Math.max(0, Math.min(240, parseInt(els.autoLockInput.value, 10) || 0));
  updateSettings(
    { autoLockMinutes: val },
    val === 0 ? "Auto-lock disabled." : `Auto-lock set to ${val} min.`
  );
});

els.savePinBtn.addEventListener("click", () => {
  const newPin = els.pinInput.value.trim();
  const currentPin = currentSettings?.hasPin
    ? (els.currentPinInput.value.trim() || activeAdminPin)
    : "";

  if (currentSettings?.hasPin && !currentPin) {
    setStatus("Enter your current PIN first.", true);
    return;
  }
  if (newPin.length < 4) {
    setStatus("New PIN must be at least 4 characters.", true);
    return;
  }

  chrome.runtime.sendMessage({ type: "SET_PIN", pin: newPin, currentPin }, (res) => {
    if (res && res.ok) {
      activeAdminPin = newPin;
      els.currentPinInput.value = "";
      els.pinInput.value = "";
      setStatus("PIN saved successfully.");
      loadSettings();
    } else {
      setStatus((res && res.error) || "Failed to save PIN.", true);
    }
  });
});

els.lockBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "LOCK_NOW" }, (res) => {
    if (res && res.ok) {
      activeAdminPin = "";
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
  updateSettings({ protectedDomains: [...existing, domain] }, `Added ${domain}`);
  els.domainInput.value = "";
});

els.wipeCurrentBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith("http")) {
    setStatus("Open a website tab first.", true);
    return;
  }
  const host = normalizeDomain(new URL(tab.url).hostname);
  chrome.runtime.sendMessage(
    { type: "PANIC_WIPE", domains: [host], adminPin: activeAdminPin },
    (res) => {
      if (res && res.ok) {
        setStatus(`Wiped ${res.removed} cookie(s) for ${host}.`);
      } else {
        setStatus((res && res.error) || "Wipe failed.", true);
      }
    }
  );
});

els.wipeAllBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "PANIC_WIPE", adminPin: activeAdminPin }, (res) => {
    if (res && res.ok) {
      setStatus(`Wiped ${res.removed} cookie(s) across protected sites.`);
      loadSettings();
    } else {
      setStatus((res && res.error) || "Wipe failed.", true);
    }
  });
});

loadSettings();
