// Background service worker for the AI Overlord companion.
//
// Responsibilities:
//  - Register a right-click "Send to AI Overlord" context menu.
//  - Forward captures to the local backend at POST /web/capture.
//  - Surface success/failure as a desktop notification.

const DEFAULT_BACKEND = "http://127.0.0.1:8765";

async function getBackendUrl() {
  const stored = await chrome.storage.local.get(["backendUrl"]);
  return (stored.backendUrl || DEFAULT_BACKEND).replace(/\/+$/, "");
}

async function postCapture(payload) {
  const base = await getBackendUrl();
  const res = await fetch(`${base}/web/capture`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  return res.json();
}

function notify(title, message, isErr = false) {
  try {
    chrome.notifications.create("", {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title,
      message: (message || "").slice(0, 240),
      priority: isErr ? 2 : 0,
    });
  } catch (_e) {
    // notifications permission may be denied; fall through silently.
  }
}

async function captureFromTab(tab, selectionText) {
  if (!tab || !tab.url) return;
  const payload = {
    url: tab.url,
    title: tab.title || "",
    selection: selectionText || "",
  };
  try {
    const json = await postCapture(payload);
    notify("Captured", `Added to graph: ${json.node?.label || tab.url}`);
  } catch (e) {
    notify("Capture failed", String(e), true);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "ai-overlord-capture",
    title: "Send to AI Overlord",
    contexts: ["page", "selection", "link", "image"],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const selection = info.selectionText || info.linkUrl || "";
  captureFromTab(tab, selection);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "capture") {
    captureFromTab(msg.tab, msg.selection).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: String(err) }),
    );
    return true; // async response
  }
  if (msg && msg.type === "get-backend") {
    getBackendUrl().then((u) => sendResponse({ url: u }));
    return true;
  }
  if (msg && msg.type === "set-backend") {
    chrome.storage.local.set({ backendUrl: msg.url || DEFAULT_BACKEND }).then(() =>
      sendResponse({ ok: true }),
    );
    return true;
  }
});
