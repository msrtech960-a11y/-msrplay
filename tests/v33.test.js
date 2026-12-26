'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }
const appDir = path.join(__dirname, '..', 'app');
const read = (p) => fs.readFileSync(path.join(appDir, p), 'utf8');
const main = read('main.js');
const index = read('renderer/index.html');
const renderer = read('renderer/renderer.js');
const strip = read('renderer/strip.html');

t('version marker v4 everywhere', () => {
  assert.ok(index.includes('v4'));
  assert.strictEqual(read('VERSION.txt').trim(), 'MSRPlay v4.7');
  assert.strictEqual(JSON.parse(read('package.json')).version, '4.4.0');
});

t('manager UI has no Control button, strip has it', () => {
  assert.ok(!index.includes('controlBtn'));
  assert.ok(!renderer.includes('controlBtn'));
  assert.ok(!/>Control</.test(index));
  assert.ok(strip.includes('controlBtn'));
});

t('strip creation failures are logged + diagnostic state', () => {
  assert.ok(main.includes('stripDiag'));
  assert.ok(main.includes('[strip] side bar তৈরি হয়নি'));
  assert.ok(main.includes('did-fail-load'));
  assert.ok(index.includes('stripStatusHelp'));
  assert.ok(renderer.includes('stripStatusHelp'));
});

t('already-running phones get strip on app start (adopt)', () => {
  assert.ok(main.includes('adopted: true'));
  assert.ok(main.includes('ensureWindowWatcher();\n  // v4') || main.includes('attach side bars to phones already running'));
  const watcher = main.slice(main.indexOf('function ensureWindowWatcher'));
  assert.ok(watcher.includes('createStrip(id)'), 'watcher attaches strip to adopted phone');
});

t('adopted phone stop does not need proc handle', () => {
  assert.ok(main.includes('const exited = !entry.proc ? true'));
});

console.log(passed + ' passed');
