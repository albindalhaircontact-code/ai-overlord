// Popup logic — capture buttons + backend URL config.

const statusEl = document.getElementById("status");
const backendInput = document.getElementById("backend");

function setStatus(text, isErr = false) {
  statusEl.textContent = text;
  statusEl.style.color = isErr ? "#ff8080" : "#7cd1ff";
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function getSelectionFromTab(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { type: "get-selection" }, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ selection: "", url: "", title: "" });
        return;
      }
      resolve(resp || { selection: "", url: "", title: "" });
    });
  });
}

document.getElementById("capture").addEventListener("click", async () => {
  setStatus("Capturing…");
  const tab = await activeTab();
  if (!tab) {
    setStatus("No active tab", true);
    return;
  }
  const sel = await getSelectionFromTab(tab.id);
  chrome.runtime.sendMessage(
    { type: "capture", tab: { url: tab.url, title: tab.title }, selection: sel.selection || "" },
    (resp) => {
      if (!resp || !resp.ok) {
        setStatus(`Failed: ${resp?.error || "unknown error"}`, true);
      } else {
        setStatus("Sent to AI Overlord.");
      }
    },
  );
});

document.getElementById("captureSelection").addEventListener("click", async () => {
  setStatus("Capturing selection…");
  const tab = await activeTab();
  if (!tab) {
    setStatus("No active tab", true);
    return;
  }
  const sel = await getSelectionFromTab(tab.id);
  if (!sel.selection) {
    setStatus("No selection on the page.", true);
    return;
  }
  chrome.runtime.sendMessage(
    { type: "capture", tab: { url: tab.url, title: tab.title }, selection: sel.selection },
    (resp) => {
      if (!resp || !resp.ok) setStatus(`Failed: ${resp?.error || "unknown error"}`, true);
      else setStatus("Selection sent.");
    },
  );
});

chrome.runtime.sendMessage({ type: "get-backend" }, (resp) => {
  if (resp && resp.url) backendInput.value = resp.url;
});

document.getElementById("save").addEventListener("click", () => {
  const url = backendInput.value.trim();
  chrome.runtime.sendMessage({ type: "set-backend", url }, (resp) => {
    if (resp && resp.ok) setStatus("Backend saved.");
    else setStatus("Failed to save backend URL.", true);
  });
});
