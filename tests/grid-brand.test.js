'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const logic = require('../app/lib/logic');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const WA = { x: 0, y: 0, width: 1920, height: 1040 };
const asp = (k) => Array(k).fill(1080 / 2400);

t('grid 1 phone centered full height', () => {
  const g = logic.gridLayout(1, WA, asp(1));
  assert.strictEqual(g.cols, 1); assert.strictEqual(g.rows, 1);
  assert.strictEqual(g.cells[0].height, 1040);
});
t('grid 2 side by side full height', () => {
  const g = logic.gridLayout(2, WA, asp(2));
  assert.strictEqual(g.cols, 2); assert.strictEqual(g.rows, 1);
  assert.strictEqual(g.cells[0].height, 1040); assert.strictEqual(g.cells[1].height, 1040);
  assert.ok(g.cells[1].x > g.cells[0].x);
  assert.ok(g.cells[0].x + g.cells[0].width <= 960 + 1);
});
t('grid 4 in a row', () => {
  const g = logic.gridLayout(4, WA, asp(4));
  assert.strictEqual(g.cols, 4); assert.strictEqual(g.rows, 1);
  assert.strictEqual(new Set(g.cells.map(c => c.y)).size, 1);
});
t('grid 6 = 4 top + 2 bottom', () => {
  const g = logic.gridLayout(6, WA, asp(6));
  assert.strictEqual(g.cols, 4); assert.strictEqual(g.rows, 2);
  assert.strictEqual(g.cells.filter(c => c.row === 0).length, 4);
  assert.strictEqual(g.cells.filter(c => c.row === 1).length, 2);
  assert.ok(g.cells[0].height <= 520);
});
t('grid 8 = 4+4, 12 = 4+4+4', () => {
  const g8 = logic.gridLayout(8, WA, asp(8));
  assert.strictEqual(g8.cols, 4); assert.strictEqual(g8.rows, 2);
  const g12 = logic.gridLayout(12, WA, asp(12));
  assert.strictEqual(g12.cols, 4); assert.strictEqual(g12.rows, 3);
  for (const c of g12.cells) { assert.ok(c.x + c.width <= 1920); assert.ok(c.y + c.height <= 1040); }
});
t('grid tight pack zero gaps, phones touching (LDPlayer)', () => {
  for (const n of [2, 4, 6, 8]) {
    for (const a of [720 / 1280, 1080 / 2400]) {
      const g = logic.gridLayout(n, WA, Array(n).fill(a));
      for (let i = 1; i < g.cells.length; i++) {
        if (g.cells[i].row === g.cells[i - 1].row)
          assert.strictEqual(g.cells[i].x - (g.cells[i - 1].x + g.cells[i - 1].width), 0, 'zero horizontal gap n=' + n);
      }
      const row0 = g.cells.filter(c => c.row === 0);
      const row1 = g.cells.filter(c => c.row === 1);
      if (row1.length) assert.strictEqual(row1[0].y - (row0[0].y + row0[0].height), 0, 'zero row gap n=' + n);
      assert.ok(g.cells.every(c => c.x >= 0 && c.y >= 0 && c.x + c.width <= 1920 && c.y + c.height <= 1040));
      // phone window keeps aspect: phoneW/(phoneH-title) ~= aspect
      assert.ok(Math.abs(g.phoneW / (g.phoneH - 32) - a) < 0.02, 'aspect kept');
    }
  }
  const g6 = logic.gridLayout(6, WA, asp(6));
  assert.strictEqual(g6.cells.filter(c => c.row === 0).length, 4);
  assert.strictEqual(g6.cells.filter(c => c.row === 1).length, 2);
});
t('arrange script targets titles + SetWindowPos', () => {
  const s = logic.arrangePsScript([{ title: 'Android Emulator - MSR-Phone-1:5554', x: 0, y: 0, width: 500, height: 1040 }]);
  assert.ok(s.includes('Android Emulator - MSR-Phone-1:5554'));
  assert.ok(s.includes('SetWindowPos')); assert.ok(s.includes('EnumWindows'));
  assert.ok(s.includes('MSR_ARRANGED')); assert.ok(s.includes('$try -lt 5'), 'arrange retries'); assert.ok(s.includes('Contains($t.Id)'), 'tolerant id match');
});
t('brand mode settings + image package', () => {
  assert.strictEqual(logic.validateSettings({}).brandMode, 'brand'); // v3.4 new phone default
  assert.strictEqual(logic.validateSettings({ brandMode: 'brand' }).brandMode, 'brand');
  assert.strictEqual(logic.validateSettings({ brandMode: 'junk' }).brandMode, 'brand');
  assert.strictEqual(logic.validateSettings({ brandMode: 'play' }).brandMode, 'play'); // existing phone preserved
  assert.strictEqual(logic.systemImagePackage(36), 'system-images;android-36;google_apis_playstore;x86_64');
  assert.strictEqual(logic.systemImagePackage(36, 'brand'), 'system-images;android-36;google_apis;x86_64');
  assert.strictEqual(logic.imageTag('brand'), 'google_apis');
});
t('brand launch args writable-system only in brand mode', () => {
  assert.ok(!logic.launchArgs({ brandMode: 'play' }, 'X', 5554).includes('-writable-system')); // existing play phone
  assert.ok(logic.launchArgs({}, 'X', 5554).includes('-writable-system')); // v3.4 default brand
  assert.ok(logic.launchArgs({ brandMode: 'brand' }, 'X', 5554).includes('-writable-system'));
  assert.strictEqual(logic.configOverrides({ brandMode: 'brand' })['PlayStore.enabled'], 'no');
  assert.strictEqual(logic.configOverrides({})['PlayStore.enabled'], 'no'); // v3.4 default brand
  assert.strictEqual(logic.configOverrides({ brandMode: 'play' })['PlayStore.enabled'], 'yes');
});
t('brand identity props + shell script', () => {
  const prof = logic.brandProfile('oppo_reno12');
  const props = logic.brandIdentityProps(prof);
  assert.strictEqual(props['ro.product.model'], 'Reno12');
  assert.strictEqual(props['ro.product.manufacturer'], 'OPPO');
  const s = logic.brandPropShellScript(prof);
  assert.ok(s.includes('ro.product.model=Reno12'));
  assert.ok(s.includes('ro.product.system.model=Reno12'));
  assert.ok(s.includes('/product/build.prop'));
  assert.ok(s.includes('MSR_BRAND_DONE'));
});
t('v3 control on phone side strip, no dashboard/card control', () => {
  const html = fs.readFileSync(path.join(__dirname, '../app/renderer/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../app/renderer/renderer.js'), 'utf8');
  assert.ok(!html.includes('syncSection') && !html.includes('controlModal'));
  assert.ok(html.includes('arrangeBtn') && !html.includes('brandModeChoice')); // v3.4 no mode option
  assert.ok(!js.includes("mk(actions, 'Control'"));
  const strip = fs.readFileSync(path.join(__dirname, '../app/renderer/strip.html'), 'utf8');
  assert.ok(strip.includes('controlBtn'));
});
console.log(n + ' grid-brand tests passed');
