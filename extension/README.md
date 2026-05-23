# AI Overlord — Chrome Companion

A tiny Manifest V3 extension that pipes web pages and selections into your
local AI Overlord backend's knowledge graph.

## Install (developer mode)

1. Start the AI Overlord backend (`python launch.py`).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and pick this `extension/` folder.
4. Click the toolbar icon → "Capture this page".

You can also right-click → **Send to AI Overlord** on any page or selection.

## What it does

- **Capture this page**: POSTs `{ url, title }` to `/web/capture`.
- **Capture selection only**: POSTs `{ url, title, selection }` to `/web/capture`.
- Adds the result as a `WebHit` node in the knowledge graph (deduplicated
  by URL).

## Configuration

The popup has a single setting: the backend URL. Defaults to
`http://127.0.0.1:8765`. Change it if your backend runs on a different host
or port.

## Icons

The PNG icons in `icons/` are placeholder gradients. Replace with your own
artwork if you ship a public build.
