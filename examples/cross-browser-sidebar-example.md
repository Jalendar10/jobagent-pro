# Cross-Browser Extension Sidebar Example

Use [cross-browser-sidebar-example.js](/Users/jalendarreddy/Documents/browser%20extstion/examples/cross-browser-sidebar-example.js) as the reusable code sample.

## What It Shows

- Chrome/Chromium with `sidePanel`: opens the native browser side panel.
- Browsers without `sidePanel`: injects a fixed iframe sidebar into the current page.
- The page reflows by adding `margin-right` equal to the sidebar width.
- Uses `globalThis.browser || globalThis.chrome` so the code can run with Firefox-style or Chrome-style extension APIs.

## Core Functions

- `openJobAgentSidebar(tab, options)`
  Opens native side panel when available, otherwise falls back to injected sidebar.

- `sendMessageToTab(tabId, message)`
  Sends a message to content script and injects the fallback content script if needed.

- `installFallbackSidebar({ sidebarUrl, width })`
  Creates/removes the iframe sidebar and adjusts the page layout.

- `registerFallbackContentListener()`
  Content-script listener for the fallback sidebar.

## Browser Notes

Chrome Side Panel API is not universal. The portable pattern is:

1. Detect `browserApi.sidePanel`.
2. Use native side panel when available.
3. Otherwise inject a sidebar iframe into the page.
4. Put the sidebar HTML in `web_accessible_resources`.

This is the part that makes it reusable across browsers instead of Chrome-only.
