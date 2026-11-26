const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function popup(minimumWidth = 120, zoom = 1, windowType = 'normal', permissionAllowed = true) {
  const elements = new Map();
  const html = fs.readFileSync(`${__dirname}/../extension/popup.html`, 'utf8');
  for (const match of html.matchAll(/id="([^"]+)"/g)) elements.set(match[1], {
    value: '', checked: false, style: {}, dataset: {}, textContent: '', disabled: false,
    classList: { toggle() {} }, handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; }
  });
  const calls = [];
  let settings = {};
  let win = { id: 3, width: 502, height: 900, left: 30, top: 50, state: 'normal', type: windowType };
  const chrome = {
    permissions: { async request(options) { calls.push(['permission', options]); return permissionAllowed; } },
    runtime: { async sendMessage(message) { calls.push(['runtime', message]); return { ok: true }; } },
    storage: { local: {
      async get(defaults) { return { ...defaults, ...settings }; },
      async set(patch) { Object.assign(settings, patch); }
    }, onChanged: { addListener() {} } },
    tabs: {
      async query() { return [{ id: 42 }]; },
      async getZoom() { return zoom; },
      async sendMessage() { return { gameFound: true, enabled: true, hideSidebars: true,
        nativeWidth: 320, platformInset: 64, hiddenCount: 2, innerWidth: (win.width - 2) / zoom, scrollbarWidth: 0 }; }
    },
    windows: {
      async getCurrent() { return { ...win }; },
      async update(id, patch) {
        calls.push(['update', id, patch]);
        win = { ...win, ...patch, ...(patch.width ? { width: Math.max(minimumWidth, patch.width) } : {}) };
        return { ...win };
      },
      async create(options) { calls.push(['create', options]); return { id: 4, ...options }; }
    }
  };
  const document = { getElementById: id => elements.get(id) };
  const window = { close() { calls.push(['close']); } };
  const context = vm.createContext({ chrome, document, window, setTimeout, clearTimeout });
  for (const name of ['shared.js', 'popup.js']) vm.runInContext(fs.readFileSync(`${__dirname}/../extension/${name}`, 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  return { elements, calls, async click(id) { await elements.get(id).handlers.click(); } };
}

test('fit button reduces actual window width and preserves window height', async () => {
  const p = await popup();
  await p.click('fitWindow');
  const update = p.calls.find(call => call[0] === 'update');
  assert.equal(update[2].width, 386);
  assert.equal('height' in update[2], false);
  assert.equal('type' in update[2], false);
  assert.equal(p.calls.some(call => call[0] === 'create'), false);
  assert.match(p.elements.get('status').textContent, /贴合游戏/);
});

test('Iron minimum-width clamping is reported instead of claiming that the window shrank', async () => {
  const p = await popup(500);
  await p.click('fitWindow');
  assert.match(p.elements.get('status').textContent, /普通窗口实际停在 500/);
  assert.match(p.elements.get('status').textContent, /保留浏览器栏位/);
});

test('an old popup can recover bookmark chrome by moving its existing tab to a normal window', async () => {
  const p = await popup(500, 1.5, 'popup');
  assert.equal(p.elements.get('restoreNormalWindow').hidden, false);
  await p.click('restoreNormalWindow');
  const options = p.calls.find(call => call[0] === 'create')[1];
  assert.equal(options.tabId, 42);
  assert.equal(options.type, 'normal');
  assert.equal(options.width, 502);
  assert.equal(options.height, 900);
  assert.equal('url' in options, false);
});

test('old popup requires recovery before fit and manual resize', async () => {
  const p = await popup(120, 1, 'popup');
  await p.click('fitWindow');
  p.elements.get('windowWidth').value = '320';
  await p.click('resizeWindow');
  assert.equal(p.calls.some(call => call[0] === 'update'), false);
  assert.match(p.elements.get('status').textContent, /恢复普通浏览器窗口/);
});

test('manual window width accepts 320 pixels', async () => {
  const p = await popup();
  p.elements.get('windowWidth').value = '320';
  await p.click('resizeWindow');
  assert.equal(p.calls.find(call => call[0] === 'update')[2].width, 320);
});

test('custom-bar button requests optional access first, then opens the same tab at existing game size', async () => {
  const p = await popup();
  await p.click('compactBookmarks');
  assert.equal(p.calls[0][0], 'permission');
  assert.equal(p.calls[0][1].permissions[0], 'bookmarks');
  const message = p.calls.find(call => call[0] === 'runtime')[1];
  assert.equal(message.tabId, 42);
  assert.equal(message.width, 386);
  assert.equal(message.type, 'gbf-clean:compact-open');
});

test('declining optional bookmarks leaves the original window open', async () => {
  const p = await popup(120, 1, 'normal', false);
  await p.click('compactBookmarks');
  assert.equal(p.calls.some(call => ['runtime','create','close'].includes(call[0])), false);
  assert.match(p.elements.get('status').textContent, /未获得书签栏权限/);
});
