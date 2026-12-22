(() => {
  let state = {
    enabled: true,
    blockMode: "listed",
    blockContextMenu: true,
    blockViewSource: true,
    blockSavePage: true,
    locked: false,
    hasPin: false,
    protectedDomains: []
  };

  let toastTimer = null;
  let lockOverlayEl = null;
  let lastActivityPing = 0;

  function normalizeDomain(input) {
    return (input || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split(":")[0];
  }

  function isDomainProtected(hostname) {
    const h = normalizeDomain(hostname);
    return (state.protectedDomains || []).some((d) => {
      const nd = normalizeDomain(d);
      return nd && (h === nd || h.endsWith("." + nd));
    });
  }

  function shouldBlockDevTools() {
    if (!state.enabled) return false;
    if (state.blockMode === "all") return true;
    return isDomainProtected(location.hostname);
  }

  function shouldShowLock() {
    return Boolean(state.locked && state.hasPin && isDomainProtected(location.hostname) && window === window.top);
  }

  function showToast(text) {
    if (window !== window.top) return;
    let el = document.getElementById("__ss_guard_toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "__ss_guard_toast";
      el.style.cssText = [
        "position:fixed",
        "bottom:20px",
        "right:20px",
        "z-index:2147483647",
        "background:#0f172a",
        "color:#f8fafc",
        "border:1px solid #10b981",
        "border-radius:10px",
        "padding:10px 14px",
        "font:600 13px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
        "box-shadow:0 12px 30px rgba(0,0,0,0.45)",
        "transition:opacity .2s ease",
        "pointer-events:none"
      ].join(";");
      (document.documentElement || document.body).appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (el) el.style.opacity = "0";
    }, 2000);
  }

  function renderLockOverlay() {
    if (!shouldShowLock()) {
      if (lockOverlayEl) {
        lockOverlayEl.remove();
        lockOverlayEl = null;
      }
      document.documentElement.style.overflow = "";
      return;
    }

    if (lockOverlayEl) return;

    const host = document.createElement("div");
    host.id = "__ss_guard_lock_host";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        .backdrop {
          position: fixed;
          inset: 0;
          background: rgba(9, 13, 22, 0.96);
          backdrop-filter: blur(24px);
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          color: #f8fafc;
        }
        .card {
          width: 340px;
          background: #111827;
          border: 1px solid #1f2937;
          border-radius: 16px;
          padding: 28px 24px;
          box-shadow: 0 24px 60px rgba(0,0,0,0.65);
          text-align: center;
        }
        .badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 48px;
          height: 48px;
          border-radius: 12px;
          background: rgba(16, 185, 129, 0.14);
          color: #34d399;
          font-size: 24px;
          margin-bottom: 12px;
        }
        h2 {
          margin: 0 0 6px;
          font-size: 18px;
          font-weight: 700;
        }
        p {
          margin: 0 0 18px;
          font-size: 13px;
          color: #94a3b8;
        }
        input {
          width: 100%;
          box-sizing: border-box;
          padding: 11px 12px;
          border-radius: 10px;
          border: 1px solid #334155;
          background: #0f172a;
          color: #f8fafc;
          font-size: 15px;
          text-align: center;
          letter-spacing: 2px;
          outline: none;
          margin-bottom: 10px;
        }
        input:focus {
          border-color: #10b981;
        }
        button {
          width: 100%;
          padding: 11px 12px;
          border: none;
          border-radius: 10px;
          background: #10b981;
          color: #052e16;
          font-weight: 700;
          font-size: 14px;
          cursor: pointer;
        }
        button:hover {
          background: #34d399;
        }
        .error {
          min-height: 18px;
          margin-top: 8px;
          font-size: 12px;
          color: #f87171;
        }
      </style>
      <div class="backdrop">
        <div class="card">
          <div class="badge">&#128274;</div>
          <h2>SessionShield Locked</h2>
          <p>${location.hostname} is protected. Enter your PIN to unlock.</p>
          <form id="unlockForm">
            <input id="pinInput" type="password" placeholder="Enter PIN" autocomplete="off" autofocus />
            <button type="submit">Unlock Site</button>
            <div class="error" id="err"></div>
          </form>
        </div>
      </div>
    `;

    const form = shadow.getElementById("unlockForm");
    const input = shadow.getElementById("pinInput");
    const err = shadow.getElementById("err");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pin = input.value.trim();
      chrome.runtime.sendMessage({ type: "VERIFY_PIN_UNLOCK", pin }, (res) => {
        if (res && res.ok) {
          state.locked = false;
          renderLockOverlay();
        } else {
          err.textContent = (res && res.error) || "Wrong PIN.";
          input.value = "";
          input.focus();
        }
      });
    });

    (document.documentElement || document.body).appendChild(host);
    document.documentElement.style.overflow = "hidden";
    lockOverlayEl = host;
    setTimeout(() => input.focus(), 50);
  }

  function handleKeyDown(e) {
    if (!shouldBlockDevTools()) return;

    const key = (e.key || "").toUpperCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    const isF12 = key === "F12" || e.keyCode === 123;
    const isDevCombo = ctrlOrMeta && e.shiftKey && ["I", "J", "C", "K", "M"].includes(key);
    const isViewSource = state.blockViewSource && ctrlOrMeta && !e.shiftKey && key === "U";
    const isSavePage = state.blockSavePage && ctrlOrMeta && !e.shiftKey && key === "S";

    if (isF12 || isDevCombo || isViewSource || isSavePage) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      showToast("SessionShield: Inspect & DevTools shortcut blocked");
      return false;
    }
  }

  function handleContextMenu(e) {
    if (!shouldBlockDevTools() || !state.blockContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    showToast("SessionShield: Right-click Inspect disabled");
    return false;
  }

  function pingActivity() {
    const now = Date.now();
    if (now - lastActivityPing < 15000) return;
    lastActivityPing = now;
    if (isDomainProtected(location.hostname) && !state.locked) {
      chrome.runtime.sendMessage({ type: "USER_ACTIVITY" });
    }
  }

  window.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("contextmenu", handleContextMenu, true);
  window.addEventListener("mousemove", pingActivity, { passive: true });
  window.addEventListener("keydown", pingActivity, { passive: true });

  function syncSettings() {
    chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (res) => {
      if (res && res.ok && res.settings) {
        state = res.settings;
        renderLockOverlay();
      }
    });
  }

  chrome.storage.onChanged.addListener(() => {
    syncSettings();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderLockOverlay, { once: true });
  }
  syncSettings();
})();
