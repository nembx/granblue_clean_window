const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalize, fitWindow, isRail } = require('../extension/shared.js');

test('window fits 320px game and its borders rather than enforcing an artificial 400px minimum', () => {
  assert.equal(fitWindow({ nativeWidth: 320, windowWidth: 502, innerWidth: 500 }), 322);
});

test('window calculation preserves existing browser zoom and includes requested spaces', () => {
  assert.equal(fitWindow({ nativeWidth: 320, leftSpace: 10, rightSpace: 20, zoom: 1.5, windowWidth: 752, innerWidth: 500 }), 527);
});

test('window calculation reserves scrollbar width without shrinking the game', () => {
  assert.equal(fitWindow({ nativeWidth: 320, scrollbarWidth: 15, windowWidth: 502, innerWidth: 500 }), 337);
});

test('settings recovered from storage are bounded and invalid selectors are filtered', () => {
  const result = normalize({ gameWidth: Infinity, leftSpace: -50, rightSpace: 700, enabled: 'false', customSidebarSelectors: ['#left', '#left', null, 12, ''] });
  assert.equal('gameWidth' in result, false);
  assert.equal(result.leftSpace, 0);
  assert.equal(result.rightSpace, 600);
  assert.equal(result.enabled, true);
  assert.deepEqual(result.customSidebarSelectors, ['#left']);
});

test('vertical rails outside the game qualify, while in-game dialogs and short buttons do not', () => {
  const game = { left: 100, right: 580 };
  assert.equal(isRail({ left: 0, right: 80, width: 80, height: 900 }, game, 900), true);
  assert.equal(isRail({ left: 580, right: 660, width: 80, height: 900 }, game, 900), true);
  assert.equal(isRail({ left: 120, right: 560, width: 440, height: 500 }, game, 900), false);
  assert.equal(isRail({ left: 590, right: 650, width: 60, height: 40 }, game, 900), false);
  assert.equal(isRail({ left: 300, right: 380, width: 80, height: 900 }, game, 900), false);
});

test('package keeps bookmarks and cross-site access optional, with game-only default hosts', () => {
  const dir = path.join(__dirname, '../extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage', 'scripting']);
  assert.deepEqual(manifest.optional_permissions, ['bookmarks']);
  assert.deepEqual(manifest.optional_host_permissions, ['http://*/*', 'https://*/*']);
  assert.deepEqual(manifest.content_scripts[0].matches, manifest.host_permissions);
  for (const url of manifest.host_permissions) assert.match(url, /^https?:\/\/(game\.granbluefantasy\.jp|gbf\.game\.mbga\.jp)\/\*$/);
  for (const file of [...manifest.content_scripts[0].js, manifest.action.default_popup, manifest.background.service_worker]) assert.ok(fs.existsSync(path.join(dir, file)), file);
  const popup = fs.readFileSync(path.join(dir, manifest.action.default_popup), 'utf8');
  for (const match of popup.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(dir, match[1])), match[1]);
});
