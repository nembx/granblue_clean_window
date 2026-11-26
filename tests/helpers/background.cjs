const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function worker(records = {}) {
  const calls = [];
  const events = {};
  const event = name => ({ addListener(fn) { events[name] = fn; } });
  const windows = new Map([[3, { id: 3, type: 'normal', width: 502, height: 900, left: 20, top: 40 }]]);
  const tabs = new Map([[42, { id: 42, windowId: 3, url: 'https://game.granbluefantasy.jp/' }], [43, { id: 43, windowId: 3, url: 'https://example.com/' }]]);
  const bookmarkTree = [{ id: '0', children: [{ id: '1', title: '书签栏', children: [
    { id: 'a', title: '活动', url: 'https://game.granbluefantasy.jp/#event' },
    { id: 'b', title: '指南', url: 'https://example.com/guide' },
    { id: 'c', title: '脚本', url: 'javascript:alert(1)' }
  ] }] }];
  const state = { allowed: true, scripts: [] };
  const session = { ...records };
  const chrome = {
    storage: { session: {
      async get(key) { return key === null ? { ...session } : { [key]: session[key] }; },
      async set(patch) { Object.assign(session, patch); },
      async remove(key) { calls.push(['remove', key]); delete session[key]; }
    } },
    tabs: {
      async get(id) { if (!tabs.has(id)) throw new Error('Tab missing'); return { ...tabs.get(id) }; },
      async update(id, patch) { calls.push(['navigate', id, patch]); Object.assign(tabs.get(id), patch); return tabs.get(id); },
      async goBack(id) { calls.push(['back', id]); },
      async goForward(id) { calls.push(['forward', id]); },
      async sendMessage(id, message) { calls.push(['message', id, message]); },
      async setZoomSettings(id, settings) { calls.push(['settings', id, settings]); },
      async setZoom(id, factor) { calls.push(['zoom', id, factor]); },
      onRemoved: event('removed'), onAttached: event('attached')
    },
    windows: {
      async get(id) { return { ...windows.get(id) }; },
      async update(id, patch) { calls.push(['resize', id, patch]); Object.assign(windows.get(id), patch); return windows.get(id); },
      async create(options) {
        calls.push(['create', options]);
        const win = { ...options, id: windows.size + 3 };
        windows.set(win.id, win); tabs.get(options.tabId).windowId = win.id;
        return win;
      }
    },
    permissions: { async contains() { return state.allowed; }, onRemoved: event('permissionRemoved') },
    scripting: {
      async getRegisteredContentScripts() { return state.scripts; },
      async registerContentScripts(scripts) { calls.push(['register', scripts]); state.scripts.push(...scripts); },
      async unregisterContentScripts() { calls.push(['unregister']); state.scripts = []; },
      async executeScript(options) { calls.push(['inject', options]); if (state.failInjection) throw new Error('Cannot inject'); }
    },
    bookmarks: {
      async getTree() { return bookmarkTree; },
      async get(id) { const node = bookmarkTree[0].children[0].children.find(b => b.id === id); if (!node) throw new Error('Bookmark missing'); return [node]; },
      ...Object.fromEntries(['onCreated','onRemoved','onChanged','onMoved','onChildrenReordered','onImportEnded'].map(name => [name, event(`bookmark:${name}`)]))
    },
    runtime: { getURL(file) { return `chrome-extension://test/${file}`; },
      onInstalled: event('installed'), onMessage: event('message') }
  };
  const context = vm.createContext({ chrome, URL });
  context.importScripts = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '../../extension', file), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../extension/background.js'), 'utf8'), context);
  const extensionSender = { url: chrome.runtime.getURL('popup.html') };
  const tabSender = id => ({ tab: { id }, url: tabs.get(id)?.url, frameId: 0 });
  return { calls, events, state, session, tabs, windows, bookmarkTree, extensionSender, tabSender,
    async send(message, sender = extensionSender) { return new Promise(resolve => events.message(message, sender, resolve)); },
    async upgrade() { events.installed(); await new Promise(resolve => setImmediate(resolve)); }
  };
}
module.exports = { worker };
