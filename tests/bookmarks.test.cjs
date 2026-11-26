const test = require('node:test');
const assert = require('node:assert/strict');
const { worker } = require('./helpers/background.cjs');
const { webURL, tree, find, initialFolder } = require('../extension/bookmarks.js');
const open = { type: 'gbf-clean:compact-open', tabId: 42, width: 322 };

test('compact opening moves the existing tab, injects the bar, and does not set zoom', async () => {
  const w = worker();
  assert.equal((await w.send(open)).ok, true);
  const options = w.calls.find(call => call[0] === 'create')[1];
  assert.equal(options.type, 'popup');
  assert.equal(options.tabId, 42);
  assert.equal(options.width, 322);
  assert.equal(options.height, 900);
  assert.equal('url' in options, false);
  assert.equal(w.state.scripts.length, 1);
  assert.equal(w.calls.find(call => call[0] === 'inject')[1].target.tabId, 42);
  assert.equal(w.calls.some(call => call[0] === 'zoom'), false);
});

test('clicking a bookmark navigates only the same compact tab and the bar can reload on the destination', async () => {
  const w = worker();
  await w.send(open);
  assert.equal((await w.send({ type: 'gbf-clean:bookmark-open', id: 'b' }, w.tabSender(42))).ok, true);
  assert.equal(w.tabs.get(42).url, 'https://example.com/guide');
  assert.equal(w.tabs.get(43).url, 'https://example.com/');
  assert.equal(w.calls.filter(call => call[0] === 'create').length, 1);
  const reload = await w.send({ type: 'gbf-clean:bar-load' }, w.tabSender(42));
  assert.equal(reload.ok, true);
  assert.equal(reload.tree[0].children[0].children[1].title, '指南');
  assert.equal(reload.tree[0].children[0].children[2].unavailable, true);
});

test('normal tabs cannot read bookmarks through the bar or navigate another compact tab', async () => {
  const w = worker();
  await w.send(open);
  const reply = await w.send({ type: 'gbf-clean:bar-load' }, w.tabSender(43));
  assert.equal(reply.ok, false);
  assert.equal('tree' in reply, false);
  assert.equal((await w.send({ type: 'gbf-clean:bookmark-open', id: 'b', tabId: 42 }, w.tabSender(43))).ok, false);
  assert.equal(w.calls.some(call => call[0] === 'navigate'), false);
});

test('bookmarklets and browser internal URLs cannot be executed as bookmarks', async () => {
  const w = worker();
  await w.send(open);
  assert.equal((await w.send({ type: 'gbf-clean:bookmark-open', id: 'c' }, w.tabSender(42))).ok, false);
  assert.equal(webURL('chrome://extensions/'), null);
  assert.equal(webURL('javascript:alert(1)'), null);
  assert.equal(webURL('file:///private.txt'), null);
  assert.equal(w.calls.some(call => call[0] === 'navigate'), false);
});

test('bookmark navigation resolves IDs locally instead of trusting a supplied URL', async () => {
  const w = worker();
  await w.send(open);
  await w.send({ type: 'gbf-clean:bookmark-open', id: 'a', url: 'https://wrong.example/' }, w.tabSender(42));
  assert.equal(w.tabs.get(42).url, 'https://game.granbluefantasy.jp/#event');
});

test('permission denial leaves the tab in the normal window', async () => {
  const w = worker(); w.state.allowed = false;
  assert.equal((await w.send(open)).ok, false);
  assert.equal(w.calls.some(call => call[0] === 'create'), false);
  assert.equal(w.tabs.get(42).windowId, 3);
});

test('injection failure recovers the same tab to a normal window instead of stranding it without controls', async () => {
  const w = worker(); w.state.failInjection = true;
  assert.equal((await w.send(open)).ok, false);
  const recovered = w.windows.get(w.tabs.get(42).windowId);
  assert.equal(recovered.type, 'normal');
  assert.equal(recovered.width, 502);
  assert.equal(w.session['gbf-clean-compact-tab-42'], undefined);
});

test('a page cannot request creation of another compact window', async () => {
  const w = worker();
  assert.equal((await w.send(open, w.tabSender(43))).ok, false);
  assert.equal(w.calls.some(call => call[0] === 'create'), false);
});

test('back, forward, resizing and normal-window recovery all target the same compact tab', async () => {
  const w = worker();
  await w.send(open);
  const sender = w.tabSender(42);
  await w.send({ type: 'gbf-clean:bar-history', direction: 'back' }, sender);
  await w.send({ type: 'gbf-clean:bar-history', direction: 'forward' }, sender);
  assert.deepEqual(w.calls.filter(call => ['back','forward'].includes(call[0])), [['back',42],['forward',42]]);
  assert.equal((await w.send({ type: 'gbf-clean:bar-resize', width: 350 }, sender)).width, 350);
  assert.equal((await w.send({ type: 'gbf-clean:bar-resize', width: NaN }, sender)).ok, false);
  await w.send({ type: 'gbf-clean:bar-normal' }, sender);
  const options = w.calls.filter(call => call[0] === 'create').at(-1)[1];
  assert.equal(options.type, 'normal');
  assert.equal(options.tabId, 42);
  assert.equal(w.session['gbf-clean-compact-tab-42'], undefined);
  assert.equal((await w.send({ type: 'gbf-clean:bar-load' }, w.tabSender(42))).ok, false);
});

test('bookmark updates refresh tracked bars, and revoked permissions remove future injection', async () => {
  const w = worker();
  await w.send(open);
  w.events['bookmark:onChanged']();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.calls.filter(call => call[0] === 'message').at(-1)[2].type, 'gbf-clean:bar-refresh');
  w.state.allowed = false;
  w.events.permissionRemoved();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.state.scripts.length, 0);
  assert.equal(w.calls.filter(call => call[0] === 'message').at(-1)[2].type, 'gbf-clean:bar-close');
});

test('folders retain nested bookmarks and names are data, not HTML', () => {
  const nodes = tree([{ id:'0', children:[{ id:'1', title:'书签栏', children:[{ id:'f', title:'<img onerror=alert(1)>', children:[{ id:'x', title:'指南', url:'https://example.com/' }] }] }] }]);
  assert.equal(initialFolder(nodes).id, '1');
  assert.equal(find(nodes, 'f').title, '<img onerror=alert(1)>');
  assert.equal(find(nodes, 'x').url, 'https://example.com/');
});
