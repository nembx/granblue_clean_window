const test = require('node:test');
const assert = require('node:assert/strict');
const { worker } = require('./helpers/background.cjs');

test('new installs never change browser zoom', async () => {
  const w = worker({});
  await w.upgrade();
  assert.equal(w.calls.length, 0);
});

test('upgrade only restores a saved 1.1 zoom override to its original value', async () => {
  const w = worker({ 'gbf-clean-original-zoom-42': { factor: 1.25, mode: 'automatic', scope: 'per-origin' }, unrelated: 'ignored' });
  await w.upgrade();
  assert.deepEqual(w.calls.filter(call => call[0] === 'zoom'), [['zoom', 42, 1.25]]);
  assert.deepEqual(w.calls.at(-1), ['remove', 'gbf-clean-original-zoom-42']);
});
