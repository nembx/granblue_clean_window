/* global chrome, GBFBookmarks */
importScripts("bookmarks.js");
// 1.2 never sets a new zoom. Only undo an existing override left by 1.1.
const originalPrefix = "gbf-clean-original-zoom-";
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.session.get(null).then(async records => {
    for (const [key, original] of Object.entries(records)) {
      if (!key.startsWith(originalPrefix)) continue;
      const tabId = Number(key.slice(originalPrefix.length));
      try {
        await chrome.tabs.setZoomSettings(tabId, { mode: "automatic", scope: "per-tab" });
        await chrome.tabs.setZoom(tabId, original.factor);
        await chrome.tabs.setZoomSettings(tabId, { mode: original.mode, scope: original.scope });
      } catch { /* The old tab may already be closed. */ }
      await chrome.storage.session.remove(key);
    }
  }).catch(() => {});
});

const barScriptId = "gbf-clean-bookmark-bar";
const required = { permissions: ["bookmarks"], origins: ["http://*/*", "https://*/*"] };
const compactKey = tabId => `gbf-clean-compact-tab-${tabId}`;
let setupQueue = Promise.resolve();
async function registerBar() {
  if (!await chrome.permissions.contains(required)) throw new Error("需要允许读取书签和在网页上显示书签栏。");
  // Serialize registration when multiple windows are opened at once.
  setupQueue = setupQueue.catch(() => {}).then(async () => {
    const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [barScriptId] });
    if (!scripts.length) await chrome.scripting.registerContentScripts([{
      id: barScriptId, matches: required.origins, js: ["bookmarks.js", "bookmark-bar.js"],
      runAt: "document_idle", persistAcrossSessions: true
    }]);
  });
  await setupQueue;
  subscribeBookmarks();
}
async function compactTab(sender) {
  if (!sender.tab?.id || !await chrome.storage.session.get(compactKey(sender.tab.id)).then(data => data[compactKey(sender.tab.id)])) return null;
  const tab = await chrome.tabs.get(sender.tab.id);
  const window = await chrome.windows.get(tab.windowId);
  if (window.type !== "popup") return null;
  return tab;
}
function extensionPopup(sender) {
  return !sender.tab && sender.url === chrome.runtime.getURL("popup.html");
}
async function openCompact(message, sender) {
  if (!extensionPopup(sender)) throw new Error("Invalid caller");
  const tab = await chrome.tabs.get(message.tabId);
  if (!GBFBookmarks.webURL(tab.url)) throw new Error("请先打开游戏网页。");
  const width = Math.round(Number(message.width));
  if (!Number.isFinite(width) || width < 120 || width > 3840) throw new Error("窗口宽度无效。");
  await registerBar();
  const original = await chrome.windows.get(tab.windowId);
  const key = compactKey(tab.id);
  await chrome.storage.session.set({ [key]: true });
  try {
    if (original.type === "popup") await chrome.windows.update(original.id, { width });
    else await chrome.windows.create({ tabId: tab.id, type: "popup", width, height: original.height,
      left: original.left, top: original.top, focused: true });
  } catch (error) {
    await chrome.storage.session.remove(key);
    throw error;
  }
  // Inject into the existing page without refreshing or creating another session.
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["bookmarks.js", "bookmark-bar.js"] });
  } catch (error) {
    await chrome.storage.session.remove(key);
    if (original.type === "normal") {
      await chrome.windows.create({ tabId: tab.id, type: "normal", width: original.width,
        height: original.height, left: original.left, top: original.top, focused: true }).catch(() => {});
    }
    throw error;
  }
  return { ok: true };
}
async function bookmarkAction(message, sender) {
  if (message.type === "gbf-clean:compact-open") return openCompact(message, sender);
  const tab = await compactTab(sender);
  if (!tab) return { ok: false, inactive: true };
  if (!await chrome.permissions.contains(required)) return { ok: false, inactive: true };
  if (message.type === "gbf-clean:bar-load") {
    return { ok: true, tree: GBFBookmarks.tree(await chrome.bookmarks.getTree()),
      window: await chrome.windows.get(tab.windowId) };
  }
  if (message.type === "gbf-clean:bookmark-open") {
    // Resolve the ID from the browser. A web page cannot supply a destination URL.
    const [bookmark] = await chrome.bookmarks.get(String(message.id));
    const url = GBFBookmarks.webURL(bookmark?.url);
    if (!url) throw new Error("此书签不是普通网页，无法在小窗口内打开。");
    await chrome.tabs.update(tab.id, { url });
    return { ok: true };
  }
  if (message.type === "gbf-clean:bar-history") {
    if (message.direction === "back") await chrome.tabs.goBack(tab.id);
    else if (message.direction === "forward") await chrome.tabs.goForward(tab.id);
    else throw new Error("Invalid direction");
    return { ok: true };
  }
  if (message.type === "gbf-clean:bar-resize") {
    const width = Math.round(Number(message.width));
    if (!Number.isFinite(width) || width < 120 || width > 3840) throw new Error("宽度请输入 120–3840 px。");
    const result = await chrome.windows.update(tab.windowId, { width });
    return { ok: true, width: result.width };
  }
  if (message.type === "gbf-clean:bar-normal") {
    const win = await chrome.windows.get(tab.windowId);
    await chrome.windows.create({ tabId: tab.id, type: "normal", width: win.width, height: win.height,
      left: win.left, top: win.top, focused: true });
    await chrome.storage.session.remove(compactKey(tab.id));
    return { ok: true };
  }
  throw new Error("Unknown action");
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!["gbf-clean:compact-open", "gbf-clean:bar-load", "gbf-clean:bookmark-open", "gbf-clean:bar-history",
    "gbf-clean:bar-resize", "gbf-clean:bar-normal"].includes(message?.type)) return;
  bookmarkAction(message, sender).then(respond).catch(error => respond({ ok: false, error: error.message }));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId => { chrome.storage.session.remove(compactKey(tabId)).catch(() => {}); });
chrome.tabs.onAttached.addListener((tabId, info) => {
  chrome.windows.get(info.newWindowId).then(async win => {
    if (win.type !== "popup") {
      await chrome.storage.session.remove(compactKey(tabId));
      chrome.tabs.sendMessage(tabId, { type: "gbf-clean:bar-close" }).catch(() => {});
    }
  }).catch(() => {});
});
async function broadcast(type) {
  const session = await chrome.storage.session.get(null);
  for (const key of Object.keys(session).filter(key => key.startsWith("gbf-clean-compact-tab-"))) {
    const tabId = Number(key.slice("gbf-clean-compact-tab-".length));
    chrome.tabs.sendMessage(tabId, { type }).catch(() => {});
  }
}
let bookmarkEventsSubscribed = false;
function subscribeBookmarks() {
  if (!chrome.bookmarks || bookmarkEventsSubscribed) return;
  bookmarkEventsSubscribed = true;
  for (const event of ["onCreated", "onRemoved", "onChanged", "onMoved", "onChildrenReordered", "onImportEnded"]) {
    chrome.bookmarks[event].addListener(() => { broadcast("gbf-clean:bar-refresh").catch(() => {}); });
  }
}
subscribeBookmarks();
chrome.permissions.onRemoved.addListener(() => {
  chrome.permissions.contains(required).then(async allowed => {
    if (!allowed) {
      await chrome.scripting.unregisterContentScripts({ ids: [barScriptId] }).catch(() => {});
      await broadcast("gbf-clean:bar-close");
    }
  }).catch(() => {});
});
