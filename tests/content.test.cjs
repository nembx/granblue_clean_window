const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { defaults } = require('../extension/shared.js');

// A small DOM/API harness verifies content-script lifecycle and storage behavior.
// It does not render CSS; layout arithmetic is checked separately in layout.test.
function createPage(initial = {}, capture = null) {
  const listeners = { storage: [], message: [], observers: [] };
  let state = { ...defaults, layoutRevision: 3, ...initial };
  const zoomCalls = [];
  class Element {
    constructor(tag, id = '', rect = {}) {
      this.tagName = tag.toUpperCase(); this.id = id; this.className = '';
      this.children = []; this.attributes = new Map(); this.parentElement = null;
      this.textContent = ''; this.style = { cssText: '' };
      this.rect = { left: 0, top: 0, width: 320, height: 1000, ...rect };
    }
    get classList() { return this.className.split(' ').filter(Boolean); }
    get offsetWidth() { return this.rect.width; }
    get parentNode() { return this.parentElement; }
    get nextSibling() { const siblings = this.parentElement?.children || []; return siblings[siblings.indexOf(this) + 1] || null; }
    get isConnected() { return this === html || Boolean(this.parentElement?.isConnected); }
    append(child) { child.parentElement = this; this.children.push(child); }
    remove() { this.parentElement.children = this.parentElement.children.filter(e => e !== this); this.parentElement = null; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    hasAttribute(key) { return this.attributes.has(key); }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height }; }
    matches(selectors) {
      return selectors.split(',').some(raw => {
        const selector = raw.trim();
        if (selector.includes(' ')) {
          const parts = selector.split(/\s+/);
          if (!this.matches(parts.pop())) return false;
          let ancestor = this.parentElement;
          while (parts.length) {
            const part = parts.pop();
            while (ancestor && !ancestor.matches(part)) ancestor = ancestor.parentElement;
            if (!ancestor) return false;
            ancestor = ancestor.parentElement;
          }
          return true;
        }
        if (selector.startsWith('#')) return this.id === selector.slice(1);
        if (selector.startsWith('.')) return this.classList.includes(selector.slice(1));
        if (/^\[[\w-]+\]$/.test(selector)) return this.attributes.has(selector.slice(1, -1));
        if (selector === '[role="navigation"]') return this.attributes.get('role') === 'navigation';
        return this.tagName.toLowerCase() === selector;
      });
    }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) || null; }
    querySelectorAll(selector) { return all(this).slice(1).filter(element => element.matches(selector)); }
  }
  const html = new Element('html', '', { width: 1000 }); html.clientWidth = 1000;
  const head = new Element('head'); const body = new Element('body');
  html.append(head); html.append(body);
  const left = new Element('nav', 'mobage-platform-menu', { left: 0, width: 80 });
  const game = new Element('div', 'game-container', { left: 80, width: 320 });
  game.style.cssText = 'width:320px;position:absolute;left:80px';
  const right = new Element('nav', 'global-menu', { left: 400, width: 80 });
  const internal = new Element('div'); internal.className = 'prt-side-menu'; game.append(internal);
  body.append(left); body.append(game); body.append(right);
  function all(node) { return [node, ...node.children.flatMap(all)]; }
  if (capture) {
    body.children = [];
    body.rect = capture.body.rect;
    html.clientWidth = capture.viewport.width;
    function rebuild(node, parent) {
      const element = new Element(node.tag, node.id, node.rect);
      element.className = node.classes.join(' ');
      element.nativeStyles = { ...node.styles };
      parent.append(element);
      for (const child of node.children || []) rebuild(child, element);
    }
    for (const node of capture.body.children) rebuild(node, body);
  }
  const document = {
    documentElement: html, head, body,
    createElement: tag => new Element(tag),
    querySelectorAll(selector) {
      if (selector.includes('[') && !selector.includes(']')) throw new Error('Invalid selector');
      return all(html).filter(element => element.matches(selector));
    },
    addEventListener() {}, removeEventListener() {}
  };
  const chrome = {
    storage: {
      local: {
        async get(fallback) { return { ...fallback, ...state }; },
        async set(patch) {
          const changes = Object.fromEntries(Object.entries(patch).map(([key, newValue]) => [key, { newValue, oldValue: state[key] }]));
          state = { ...state, ...patch };
          listeners.storage.forEach(listener => listener(changes, 'local'));
        }
      },
      onChanged: { addListener(listener) { listeners.storage.push(listener); } }
    },
    runtime: {
      async sendMessage(message) { zoomCalls.push(message.factor); return { ok: true, factor: message.factor || 1 }; },
      onMessage: { addListener(listener) { listeners.message.push(listener); } }
    }
  };
  class MutationObserver { constructor(callback) { listeners.observers.push(callback); } observe() {} }
  const window = { innerWidth: html.clientWidth, innerHeight: 900, devicePixelRatio: 2, location: { hostname: 'game.granbluefantasy.jp' },
    getComputedStyle(element) { return { position: 'absolute', width: `${element.rect.width}px`, transform: 'none', zoom: '1', ...element.nativeStyles }; },
    addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({ document, chrome, window, HTMLElement: Element, MutationObserver, CSS: { escape: value => value }, setTimeout, clearTimeout });
  for (const file of ['shared.js', 'content.js']) vm.runInContext(fs.readFileSync(`${__dirname}/../extension/${file}`, 'utf8'), context);
  const ready = new Promise(resolve => setImmediate(resolve));
  async function status() {
    await ready;
    return new Promise(resolve => listeners.message[0]({ type: 'gbf-clean:status' }, {}, resolve));
  }
  return { ready, status, html, body, game, left, right, internal, document, chrome, Element, zoomCalls,
    effective(element, property) {
      let value = element.nativeStyles?.[property];
      const cssName = property.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`);
      const stylesheet = document.querySelectorAll('#gbf-clean-style')[0].textContent;
      for (const match of stylesheet.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
        if (!element.matches(match[1])) continue;
        for (const declaration of match[2].split(';')) {
          const colon = declaration.indexOf(':');
          if (declaration.slice(0, colon).trim() === cssName) value = declaration.slice(colon + 1).replace(/\s*!important/g, '').trim();
        }
      }
      return value;
    },
    async diagnose() { await ready; return new Promise(resolve => listeners.message[0]({ type: 'gbf-clean:diagnose' }, {}, resolve)); },
    get stylesheet() { return document.querySelectorAll('#gbf-clean-style')[0].textContent; },
    mutate(target) { listeners.observers.forEach(callback => callback([{ target }])); }
  };
}

test('auto detection hides external rails but keeps internal game controls', async () => {
  const page = createPage();
  const status = await page.status();
  assert.equal(status.gameFound, true);
  assert.equal(status.hiddenCount, 2);
  assert.ok(page.left.hasAttribute('data-gbf-clean-hidden'));
  assert.equal(page.effective(page.left, 'visibility'), 'hidden');
  assert.ok(page.right.hasAttribute('data-gbf-clean-hidden'));
  assert.equal(page.internal.hasAttribute('data-gbf-clean-hidden'), false);
  assert.equal(page.zoomCalls.length, 0);
  assert.doesNotMatch(page.stylesheet, /zoom:/);
});

const capture = require('../fixtures/captured-layout.json');
test('captured page: hiding and showing rails preserves the 64px flex slot', async () => {
  const page = createPage({ ...capture.settings, enabled: true }, capture);
  const status = await page.status();
  const shell = page.body.children[0];
  const slot = shell.children[0];
  const right = page.document.querySelectorAll('#cnt-submenu-navi-vertical')[0];
  assert.equal(status.platformInset, 64);
  assert.equal(page.effective(shell, 'display'), 'flex', 'keep native horizontal flex layout');
  assert.equal(page.effective(shell, 'position'), 'absolute', 'keep native viewport positioning');
  assert.equal(page.effective(slot, 'display'), 'block');
  assert.equal(page.effective(slot, 'width'), '64px');
  for (const rail of [slot, right]) assert.equal(page.effective(rail, 'visibility'), 'hidden');
  await page.chrome.storage.local.set({ hideSidebars: false });
  assert.equal((await page.status()).hiddenCount, 0);
  for (const rail of [slot, right]) assert.notEqual(page.effective(rail, 'visibility'), 'hidden');
});

test('captured page: selecting an event page must keep header, dialogs and footer in one 320px game', async () => {
  const page = createPage({ ...capture.settings, enabled: true }, capture);
  const status = await page.status();
  const container = page.document.querySelectorAll('#mobage-game-container')[0];
  const wrapper = page.document.querySelectorAll('#wrapper')[0];
  const event = page.document.querySelectorAll('#cnt-teamraid-top')[0];
  assert.ok(container.hasAttribute('data-gbf-clean-root'), 'promote saved inner selection to complete game');
  assert.equal(event.hasAttribute('data-gbf-clean-root'), false);
  assert.equal(page.effective(wrapper, 'position'), 'relative', 'keep header/footer containing block');
  assert.equal(page.effective(wrapper, 'width'), '320px', 'do not stretch wrapper to 500px');
  assert.equal(page.effective(container, 'width'), '436px', 'keep the native outer container width');
  assert.equal(status.hiddenCount, 2);
  const right = page.document.querySelectorAll('#cnt-submenu-navi-vertical')[0];
  assert.ok(right.hasAttribute('data-gbf-clean-hidden'));
  const gameMenu = page.document.querySelectorAll('.prt-global-menu')[0];
  assert.equal(gameMenu.hasAttribute('data-gbf-clean-hidden'), false);
});

test('disabling restores original attributes and styles without erasing inline page styles', async () => {
  const page = createPage();
  await page.ready;
  const original = page.game.style.cssText;
  await page.chrome.storage.local.set({ enabled: false });
  const status = await page.status();
  assert.equal(status.enabled, false);
  assert.equal(status.hiddenCount, 0);
  assert.equal(page.stylesheet, '');
  assert.equal(page.game.style.cssText, original);
  for (const node of [page.html, page.body, page.game, page.left, page.right]) {
    assert.equal([...node.attributes.keys()].some(key => key.startsWith('data-gbf-clean-')), false);
  }
});

test('showing sidebars keeps the native game width and ignores obsolete zoom settings', async () => {
  const page = createPage({ hideSidebars: false, gameWidth: 640 });
  const status = await page.status();
  assert.equal(status.hiddenCount, 0);
  assert.equal(status.nativeWidth, 320);
  assert.equal(page.zoomCalls.length, 0);
  assert.doesNotMatch(page.stylesheet, /zoom:/);
});

test('replacement game containers after a route change are detected automatically', async () => {
  const page = createPage();
  await page.ready;
  page.game.remove();
  const replacement = new page.Element('div', 'game-container', { left: 80, width: 320 });
  page.body.append(replacement);
  page.mutate(page.body);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.ok(replacement.hasAttribute('data-gbf-clean-root'));
  assert.equal(page.game.hasAttribute('data-gbf-clean-root'), false);
  assert.equal((await page.status()).hiddenCount, 2);
});

test('saved manual selectors support unrecognized containers and ignore invalid selectors', async () => {
  const page = createPage({ customGameSelector: '#my-game', customSidebarSelectors: ['#my-rail', '[invalid'] });
  page.game.id = 'my-game';
  page.right.id = 'my-rail';
  const status = await page.status();
  assert.equal(status.gameFound, true);
  assert.equal(status.hiddenCount, 2);
  assert.ok(page.game.hasAttribute('data-gbf-clean-root'));
});

test('a manual rail selector cannot hide the game or its ancestor', async () => {
  const page = createPage({ customSidebarSelectors: ['body', '#game-container'] });
  const status = await page.status();
  assert.equal(status.hiddenCount, 2);
  assert.equal(page.game.hasAttribute('data-gbf-clean-hidden'), false);
  assert.equal(page.body.hasAttribute('data-gbf-clean-hidden'), false);
});

test('without a known game root, unbranded game menus remain visible', async () => {
  const page = createPage();
  page.game.id = 'unknown';
  const status = await page.status();
  assert.equal(status.gameFound, false);
  assert.equal(status.hiddenCount, 1);
  assert.equal(page.right.hasAttribute('data-gbf-clean-hidden'), false);
  assert.equal(page.internal.hasAttribute('data-gbf-clean-hidden'), false);
});

test('upgrade clears old empty margins and obsolete inner selection without changing zoom', async () => {
  const page = createPage({ layoutRevision: 0, enabled: false, gameWidth: 640, customGameSelector: '#cnt-teamraid-top' });
  const status = await page.status();
  assert.equal(status.enabled, true);
  assert.equal(status.nativeWidth, 320);
  const stored = await page.chrome.storage.local.get({});
  assert.equal(stored.layoutRevision, 3);
  assert.equal(stored.customGameSelector, '');
  assert.equal(stored.leftSpace, 0);
  assert.equal(stored.rightSpace, 0);
  assert.equal(page.zoomCalls.length, 0);
});

test('captured page: old doubled width is ignored and the game stays native without centering margins', async () => {
  const page = createPage({ ...capture.settings, enabled: true, gameWidth: 640 }, capture);
  await page.status();
  assert.equal(page.zoomCalls.length, 0);
  const wrapper = page.document.querySelectorAll('#wrapper')[0];
  const event = page.document.querySelectorAll('#cnt-teamraid-top')[0];
  const footer = page.document.querySelectorAll('.cnt-global-footer')[0];
  assert.equal(page.effective(wrapper, 'position'), 'relative');
  assert.equal(page.effective(wrapper, 'width'), '320px');
  assert.equal(page.effective(event, 'marginLeft'), '0px');
  assert.equal(page.effective(page.document.querySelectorAll('#mobage-game-container')[0], 'marginLeft'), '0px');
  assert.equal(page.effective(footer, 'top'), '2235px');
  assert.doesNotMatch(page.stylesheet, /zoom:|position: static|display: block/);
  await page.chrome.storage.local.set({ enabled: false });
  await page.status();
  assert.equal(page.zoomCalls.length, 0);
});

test('default spacing preserves page-defined game margins', async () => {
  const page = createPage();
  page.game.nativeStyles = { marginLeft: 'auto', marginRight: 'auto' };
  await page.status();
  assert.equal(page.effective(page.game, 'marginLeft'), 'auto');
  assert.equal(page.effective(page.game, 'marginRight'), 'auto');
  await page.chrome.storage.local.set({ rightSpace: 20 });
  await page.status();
  assert.equal(page.effective(page.game, 'marginLeft'), 'auto');
  assert.equal(page.effective(page.game, 'marginRight'), '20px');
});

test('captured page: chat keeps native positioning unless a left margin is requested', async () => {
  const page = createPage({ ...capture.settings, enabled: true }, capture);
  await page.status();
  const container = page.document.querySelectorAll('#mobage-game-container')[0];
  const chat = page.document.querySelectorAll('#chat-open')[0];
  assert.doesNotMatch(page.stylesheet, /chat-mask/);
  assert.equal(page.effective(chat, 'left'), '64px');
  await page.chrome.storage.local.set({ leftSpace: 26 });
  container.rect.left = 90;
  await page.status();
  assert.equal(page.effective(chat, 'left'), '90px');
  assert.equal(page.effective(chat, 'marginLeft'), '280px');
  assert.equal(page.effective(chat, 'position'), 'fixed');
  await page.chrome.storage.local.set({ enabled: false });
  await page.status();
  assert.equal(page.effective(chat, 'left'), '64px');
});

test('diagnostic export captures both states and restores page without exporting body text', async () => {
  const page = createPage();
  await page.status();
  page.game.textContent = 'Private player text';
  const report = await page.diagnose();
  assert.equal(report.format, 'gbf-clean-layout-v1');
  assert.ok(report.previousLayout.game.marked.includes('data-gbf-clean-root'));
  assert.equal(report.nativeLayout.game.marked.length, 0);
  assert.equal(report.nativeLayout.viewport.width, 1000);
  assert.equal(report.nativeLayout.game.rect.width, 320);
  assert.equal(page.stylesheet, '');
  assert.equal(report.settings.enabled, false);
  assert.equal((await page.status()).enabled, false);
  assert.equal(JSON.stringify(report).includes('Private player text'), false);
});
