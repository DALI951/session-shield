const params = new URLSearchParams(location.search);
const target = params.get("target") || "chrome://extensions";
const form = document.getElementById("unlockForm");
const input = document.getElementById("pinInput");
const err = document.getElementById("err");

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const pin = input.value.trim();
  if (!pin) {
    err.textContent = "Please enter your PIN.";
    return;
  }
  chrome.runtime.sendMessage({ type: "UNLOCK_EXTENSIONS_PAGE", pin }, (res) => {
    if (res && res.ok) {
      chrome.tabs.getCurrent((tab) => {
        if (tab && tab.id) {
          chrome.tabs.update(tab.id, { url: target });
        } else {
          location.href = target;
        }
      });
    } else {
      err.textContent = (res && res.error) || "Incorrect PIN.";
      input.value = "";
      input.focus();
    }
  });
});
