'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

t('window size presets small/medium/large, default medium', () => {
  assert.deepStrictEqual(L.WINDOW_SIZES.map((w) => w.id), ['small', 'medium', 'large']);
  assert.strictEqual(L.DEFAULT_WINDOW_SIZE, 'medium');
  assert.strictEqual(L.validateSettings({}).windowSize, 'medium'); // old phones
  assert.strictEqual(L.validateSettings({ windowSize: 'small' }).windowSize, 'small');
  assert.strictEqual(L.validateSettings({ windowSize: 'huge' }).windowSize, 'medium');
});

t('windowScale keeps proportional target height per resolution', () => {
  const small = L.windowScale({ windowSize: 'small', height: 2400 });
  const medium = L.windowScale({ windowSize: 'medium', height: 2400 });
  const large = L.windowScale({ windowSize: 'large', height: 2400 });
  assert.ok(small < medium && medium < large);
  assert.ok(Math.abs(small * 2400 - 560) < 3);
  assert.ok(Math.abs(medium * 2400 - 760) < 3);
  // same window height whatever the phone resolution
  assert.ok(Math.abs(L.windowScale({ windowSize: 'small', height: 1280 }) * 1280 - 560) < 3);
  // clamped to emulator range
  assert.ok(L.windowScale({ windowSize: 'large', height: 800 }) <= 1);
  assert.ok(L.windowScale({ windowSize: 'small', height: 3840 }) >= 0.12);
});

t('launchArgs carries -scale matching preset', () => {
  const a = L.launchArgs({ windowSize: 'small', resolution: '1080x2400' }, 'MSR-Phone-1', 5554);
  assert.strictEqual(a[a.indexOf('-scale') + 1], String(L.windowScale({ windowSize: 'small', height: 2400 })));
  const b = L.launchArgs({}, 'MSR-Phone-1', 5554);
  assert.ok(b.includes('-scale')); // default medium, never missing
});

t('emulatorUserIni sets window.scale, preserves x/y/uuid', () => {
  const before = 'window.x = 300\nwindow.y = 90\nuuid = 12345\nwindow.scale = 0.9\n';
  const after = L.emulatorUserIni(before, 0.233);
  assert.ok(after.includes('window.scale = 0.233'));
  assert.ok(after.includes('window.x = 300'));
  assert.ok(after.includes('uuid = 12345'));
  assert.strictEqual((after.match(/window\.scale/g) || []).length, 1);
  const fresh = L.emulatorUserIni('', 0.317);
  assert.ok(fresh.includes('window.scale = 0.317') && fresh.includes('window.x'));
});

t('dashboard sync panel state: master, tickable followers, canStart', () => {
  const inst = [
    { id: 'a', status: 'running' }, { id: 'b', status: 'running' },
    { id: 'c', status: 'stopped' }, { id: 'd', status: 'starting' },
  ];
  const st = L.syncPanelState(inst, { active: false }, 'a', ['b', 'c', 'a']);
  assert.strictEqual(st.masterId, 'a');
  assert.deepStrictEqual(st.followerCandidateIds, ['b', 'd']); // stopped + master excluded
  assert.deepStrictEqual(st.followerIds, ['b']); // invalid ticks dropped
  assert.strictEqual(st.canStart, true);
  assert.strictEqual(st.needMorePhones, false);
  const one = L.syncPanelState([{ id: 'a', status: 'running' }], { active: false }, 'a', []);
  assert.strictEqual(one.needMorePhones, true);
  assert.strictEqual(one.canStart, false);
  const active = L.syncPanelState(inst, { active: true }, 'b', ['a']);
  assert.strictEqual(active.canStart, false);
  assert.strictEqual(active.canStop, true);
});

t('v3: control on phone side strip, NOT dashboard/card/modal; no Log panel', () => {
  const html = fs.readFileSync(path.join(__dirname, '../app/renderer/index.html'), 'utf8');
  assert.ok(!html.includes('id="controlModal"'));
  assert.ok(!html.includes('id="logPanel"'));
  assert.ok(html.includes('id="phoneList"') && html.includes('id="selectAll"'));
  assert.ok(html.includes('id="batchStart"') && html.includes('id="searchBox"'));
  const strip = fs.readFileSync(path.join(__dirname, '../app/renderer/strip.html'), 'utf8');
  assert.ok(strip.includes('id="controlBtn"') && strip.includes('data-key="26"'));
  assert.ok(html.includes('name="windowChoice"'));
});

console.log(passed + ' window-sync tests passed');
