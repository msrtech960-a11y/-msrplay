'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }
const appDir = path.join(__dirname, '..', 'app');
const read = (p) => fs.readFileSync(path.join(appDir, p), 'utf8');
const main = read('main.js');
const renderer = read('renderer/renderer.js');

t('auto-arrange blocked while generating, manual grid press allowed', () => {
  assert.strictEqual(L.autoArrangeAllowed(true, 'auto'), false);
  assert.strictEqual(L.autoArrangeAllowed(true, undefined), false);
  assert.strictEqual(L.autoArrangeAllowed(true, 'manual'), true);
  assert.strictEqual(L.autoArrangeAllowed(false, 'auto'), true);
});

t('strip never hides on missed watcher ticks while generating', () => {
  assert.strictEqual(L.stripHideDecision({ missedTicks: 1, generating: true }), false);
  assert.strictEqual(L.stripHideDecision({ missedTicks: 99, generating: true }), false);
  assert.strictEqual(L.stripHideDecision({ missedTicks: 2, generating: false }), false);
  assert.strictEqual(L.stripHideDecision({ missedTicks: 3, generating: false }), true);
  assert.strictEqual(L.stripHideDecision({ minimized: true, generating: true }), true);
});

t('create/copy/recreate/clone all count as generating', () => {
  assert.ok(main.includes('function isGenerating()'));
  assert.ok(main.includes('cloneBatch.active'), 'clone counts as generating');
  assert.ok(/createInstance\(input\) \{\s*return withGenerating/.test(main));
  assert.ok(/updateAndroid\(id, api, mode\) \{\s*return withGenerating/.test(main));
  assert.ok(/updateInstance\(id, input\) \{\s*return withGenerating/.test(main));
});

t('generate paths never arrange/hide/minimize/stop running phones', () => {
  assert.ok(main.includes('if (isGenerating()) return; // defer'), 'scheduleArrange defers');
  assert.ok(main.includes('autoArrangeAllowed(isGenerating(), reason)'), 'arrange guard');
  assert.ok(main.includes('stripHideDecision({ missedTicks: missed, generating: isGenerating() })'), 'strip guard');
  const cloneBody = main.slice(main.indexOf('async function cloneOne'), main.indexOf('async function cancelCloneBatch'));
  assert.ok(!/scheduleArrange|arrangeWindows|\.hide\(\)|\.minimize\(|stopInstance|emu.*kill/.test(cloneBody),
    'clone path touches no running window/process');
  const createBody = main.slice(main.indexOf('async function createInstanceInner'), main.indexOf('// Android version update'));
  assert.ok(!/scheduleArrange|arrangeWindows|\.hide\(\)|\.minimize\(|stopInstance/.test(createBody),
    'create path touches no running window/process');
});

t('renderer generate is background, no global busy disabling other phones', () => {
  assert.ok(renderer.includes('function actBackground'));
  assert.ok(renderer.includes("actBackground(async () => window.msr.create(input)"));
  assert.ok(renderer.includes("actBackground(() => window.msr.updateAndroid"));
  assert.ok(!renderer.includes('act(async () => {\n      const res = await window.msr.create'), 'create not via busy act()');
});

console.log(passed + ' passed');
