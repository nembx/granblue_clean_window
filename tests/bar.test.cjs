const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function page(active = true, platformPage = true) {
  const messages = [], listeners = new Set(), shadows = [];
  const bookTree = [{ id: '0', children: [{ id:'1', title:'书签栏', children:[
    { id:'a', title:'活动', url:'https://game.granbluefantasy.jp/#event' },
    { id:'f', title:'攻略', children:[{ id:'b', title:'<img onerror=alert(1)>', url:'https://example.com/' }] }
  ] }] }];
  let enabled = active;
  class Node {
    constructor(tag = 'div', id = '') {
      this.tagName = tag.toUpperCase(); this.id = id; this.children = []; this.parentElement = null;
      this.attributes = new Map(); this.style = {}; this.handlers = {}; this.hidden = false; this.textContent = '';
    }
    append(node) { node.parentElement = this; this.children.push(node); }
    replaceChildren(...nodes) { this.children = []; nodes.forEach(node => this.append(node)); }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = null; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    hasAttribute(key) { return this.attributes.has(key); }
    closest(selector) { return this.hasAttribute(selector.slice(1,-1)) ? this : this.parentElement?.closest(selector) || null; }
    addEventListener(type, callback) { this.handlers[type] = callback; }
    getElementById(id) { return this.id === id ? this : this.children.map(child => child.getElementById(id)).find(Boolean) || null; }
    attachShadow(options) {
      const shadow = new Node('shadow'); shadow.mode = options.mode; shadows.push(shadow);
      return shadow;
    }
    set innerHTML(value) {
      for (const match of value.matchAll(/id="([^"]+)"/g)) this.append(new Node('div', match[1]));
      this.getElementById('menu').hidden = true;
    }
  }
  const html = new Node('html'), body = new Node('body'), head = new Node('head');
  html.append(head); html.append(body);
  const shell = new Node('div'); body.append(shell);
  if (platformPage) shell.append(new Node('div', 'mobage-game-container'));
  const document = { documentElement:html, body, head, createElement:tag => new Node(tag), getElementById:id => html.getElementById(id) };
  const window = { getComputedStyle:node => ({ position:node === shell ? 'absolute' : 'static', paddingTop: '4px' }), addEventListener() {}, removeEventListener() {} };
  const chrome = { runtime: {
    async sendMessage(message) {
      messages.push(message);
      if (message.type === 'gbf-clean:bar-load') return enabled ? { ok:true, tree:bookTree, window:{ width:322 } } : { ok:false, inactive:true };
      return { ok:true, width:message.width };
    },
    onMessage: { addListener(fn) { listeners.add(fn); }, removeListener(fn) { listeners.delete(fn); } }
  } };
  class MutationObserver { observe() {} disconnect() {} }
  const context = vm.createContext({ chrome, document, window, MutationObserver, URL, setTimeout, clearTimeout });
  const script = fs.readFileSync(`${__dirname}/../extension/bookmark-bar.js`, 'utf8');
  vm.runInContext(fs.readFileSync(`${__dirname}/../extension/bookmarks.js`, 'utf8'), context);
  vm.runInContext(script, context);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  return { html, head, body, shell, shadows, messages, context,
    shadow:() => shadows.at(-1),
    async click(node) { await node.handlers.click(); await settle(); },
    async reinject() { vm.runInContext(script, context); await settle(); },
    async message(type) { for (const fn of [...listeners]) fn({ type }); await settle(); },
    activate() { enabled = true; },
    dispose() { context.__gbfBookmarkBar?.close(); }
  };
}

test('bar buttons select nested local folders and send only a bookmark ID for same-tab navigation', async () => {
  const p = await page();
  try {
    const shadow = p.shadow();
    assert.equal(shadow.mode, 'closed');
    const strip = shadow.getElementById('strip');
    await p.click(strip.children[1]);
    assert.equal(strip.children[0].textContent, '<img onerror=alert(1)>');
    await p.click(strip.children[0]);
    const message = p.messages.at(-1);
    assert.equal(message.type, 'gbf-clean:bookmark-open');
    assert.equal(message.id, 'b');
    assert.equal('url' in message, false);
  } finally { p.dispose(); }
});

test('game shell reserves 36px for the bar and cleanup restores native attributes', async () => {
  const p = await page();
  assert.ok(p.shell.hasAttribute('data-gbf-bookmark-shell'));
  assert.equal(p.body.hasAttribute('data-gbf-bookmark-body'), false);
  assert.match(p.head.children[0].textContent, /top:36px/);
  await p.message('gbf-clean:bar-close');
  assert.equal(p.shell.hasAttribute('data-gbf-bookmark-shell'), false);
  assert.equal(p.head.children.length, 0);
});

test('another destination mounts its own toolbar with space for normal document content', async () => {
  const p = await page(true, false);
  try {
    assert.ok(p.body.hasAttribute('data-gbf-bookmark-body'));
    assert.match(p.head.children[0].textContent, /padding-top:40px/);
  } finally { p.dispose(); }
  assert.equal(p.body.hasAttribute('data-gbf-bookmark-body'), false);
});

test('inactive tabs mount no bookmark DOM, and manual injection after moving a tab mounts one bar', async () => {
  const p = await page(false);
  try {
    assert.equal(p.shadows.length, 0);
    p.activate();
    await p.reinject();
    await p.reinject();
    assert.equal(p.shadows.length, 1);
  } finally { p.dispose(); }
});

test('toolbar back and width controls use extension actions, without touching game input', async () => {
  const p = await page();
  try {
    await p.click(p.shadow().getElementById('back'));
    assert.equal(p.messages.at(-1).direction, 'back');
    p.shadow().getElementById('width').value = '350';
    await p.click(p.shadow().getElementById('resize'));
    assert.equal(p.messages.at(-1).type, 'gbf-clean:bar-resize');
    assert.equal(p.messages.at(-1).width, 350);
  } finally { p.dispose(); }
});
