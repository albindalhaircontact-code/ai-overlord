// Content script — exposes a `getSelection` helper to the popup/background.
// We don't auto-send anything; the user always triggers the capture.

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "get-selection") {
    const sel = (window.getSelection && window.getSelection().toString()) || "";
    sendResponse({
      selection: sel,
      url: window.location.href,
      title: document.title,
    });
    return true;
  }
});
