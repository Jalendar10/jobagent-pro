/*
  Cross-browser extension sidebar example

  Purpose:
  - Use Chrome's native sidePanel API when it exists.
  - Fall back to an injected page sidebar/iframe for Firefox, Edge variants,
    older Chromium builds, or any browser that does not expose sidePanel.

  Files you normally need in a real extension:
  - manifest.json
  - background/service-worker.js using openJobAgentSidebar()
  - content/sidebar-fallback.js using installFallbackSidebar()
  - sidebar/sidebar.html for the actual UI

  This file keeps the important code together so it can be copied elsewhere.
*/

const browserApi = globalThis.browser || globalThis.chrome;

export async function openJobAgentSidebar(tab, options = {}) {
  const sidebarPath = options.sidebarPath || 'sidebar/sidebar.html';
  const tabId = tab?.id;
  if (!browserApi || !tabId) {
    return { ok: false, error: 'Extension API or active tab is not available.' };
  }

  if (browserApi.sidePanel?.open && browserApi.sidePanel?.setOptions) {
    await browserApi.sidePanel.setOptions({
      tabId,
      path: sidebarPath,
      enabled: true
    });
    await browserApi.sidePanel.open({ tabId });
    return { ok: true, mode: 'native-side-panel' };
  }

  await sendMessageToTab(tabId, {
    type: 'INSTALL_FALLBACK_SIDEBAR',
    sidebarUrl: browserApi.runtime.getURL(sidebarPath),
    width: options.width || 380
  });
  return { ok: true, mode: 'injected-sidebar' };
}

export async function sendMessageToTab(tabId, message) {
  try {
    return await browserApi.tabs.sendMessage(tabId, message);
  } catch {
    await browserApi.scripting.executeScript({
      target: { tabId },
      files: ['content/sidebar-fallback.js']
    });
    return browserApi.tabs.sendMessage(tabId, message);
  }
}

export function installFallbackSidebar({ sidebarUrl, width = 380 }) {
  const existing = document.getElementById('jobagent-fallback-sidebar');
  if (existing) {
    existing.remove();
    document.documentElement.style.removeProperty('--jobagent-sidebar-width');
    document.body.style.removeProperty('margin-right');
    return { ok: true, closed: true };
  }

  const frame = document.createElement('iframe');
  frame.id = 'jobagent-fallback-sidebar';
  frame.src = sidebarUrl;
  frame.allow = 'clipboard-read; clipboard-write';
  Object.assign(frame.style, {
    position: 'fixed',
    top: '0',
    right: '0',
    width: `${width}px`,
    height: '100vh',
    border: '0',
    borderLeft: '1px solid #d8ded9',
    zIndex: '2147483647',
    background: '#fbfaf7',
    boxShadow: '-12px 0 28px rgba(0, 0, 0, 0.12)'
  });

  document.documentElement.style.setProperty('--jobagent-sidebar-width', `${width}px`);
  document.body.style.marginRight = `${width}px`;
  document.body.style.transition = 'margin-right 160ms ease';
  document.documentElement.appendChild(frame);
  return { ok: true, mode: 'injected-sidebar' };
}

export function registerFallbackContentListener() {
  const runtime = browserApi?.runtime;
  if (!runtime?.onMessage) return;

  runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'INSTALL_FALLBACK_SIDEBAR') return false;
    Promise.resolve(installFallbackSidebar(message))
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  });
}

/*
  Minimal manifest pieces:

  {
    "manifest_version": 3,
    "permissions": ["activeTab", "tabs", "scripting", "storage"],
    "host_permissions": ["<all_urls>"],
    "background": {
      "service_worker": "background/service-worker.js",
      "type": "module"
    },
    "action": {
      "default_title": "Open sidebar"
    },
    "web_accessible_resources": [
      {
        "resources": ["sidebar/sidebar.html"],
        "matches": ["<all_urls>"]
      }
    ]
  }

  Chrome-only optional enhancement:

  {
    "permissions": ["sidePanel"],
    "side_panel": {
      "default_path": "sidebar/sidebar.html"
    }
  }

  Background usage:

  chrome.action.onClicked.addListener(async (tab) => {
    await openJobAgentSidebar(tab);
  });

  Content fallback file usage:

  import { registerFallbackContentListener } from '../examples/cross-browser-sidebar-example.js';
  registerFallbackContentListener();
*/
