'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
const S = require('../app/lib/sync');
let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }

t('strip full height flush right, scales with phone height', () => {
  // v4.2: bar sits OUTSIDE phone right edge, exactly over Google's
  // white toolbar window — one bar, white fully covered.
  const small = L.stripRect({ x: 0, y: 0, width: 320, height: 560 });
  const big = L.stripRect({ x: 0, y: 0, width: 480, height: 1040 });
  assert.strictEqual(small.height, 560); assert.strictEqual(big.height, 1040);
  assert.strictEqual(small.x, 314);
  assert.strictEqual(big.x, 474);
  assert.ok(small.width >= 56 && big.width >= 56);
  assert.ok(L.stripScale(1040) > L.stripScale(560));
});
t('window watcher script polls rects', () => {
  const s = L.windowWatchPsScript();
  assert.ok(s.includes('GetWindowRect') && s.includes('MSR_TICK') && s.includes('150'));
});
t('brand persistence: normalize repairs old instance, device_name quoted', () => {
  const inst = L.normalizeInstance({ id: 'X', name: 'X', settings: { device: 'oppo_reno12' } });
  assert.strictEqual(inst.settings.brand, 'Oppo');
  assert.strictEqual(inst.settings.model, 'Reno12');
  assert.strictEqual(L.deviceNameArg(L.brandProfile('oppo_reno12')), "'Oppo Reno12'");
  const round = L.validateSettings(inst.settings);
  assert.strictEqual(round.device, 'oppo_reno12');
});
t('SIM number clean format', () => {
  assert.strictEqual(L.sanitizePhoneNumber('01712-345678'), '+8801712345678');
  assert.strictEqual(L.formatPhoneNumber('01712345678'), '+880 1712-345678');
  assert.strictEqual(L.sanitizePhoneNumber('008801712345678'), '+8801712345678');
});
function tapLines(t, x, y) {
  const hx = Math.round(x * 32767).toString(16).padStart(8, '0');
  const hy = Math.round(y * 32767).toString(16).padStart(8, '0');
  return [
    `[ ${t}.000000] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   0000000a`,
    `[ ${t}.000100] /dev/input/event2: EV_ABS       ABS_MT_POSITION_X    ${hx}`,
    `[ ${t}.000200] /dev/input/event2: EV_ABS       ABS_MT_POSITION_Y    ${hy}`,
    `[ ${t}.000300] /dev/input/event2: EV_KEY       BTN_TOUCH            DOWN`,
    `[ ${t}.000400] /dev/input/event2: EV_SYN       SYN_REPORT           00000000`,
    `[ ${t}.100000] /dev/input/event2: EV_ABS       ABS_MT_TRACKING_ID   ffffffff`,
    `[ ${t}.100100] /dev/input/event2: EV_KEY       BTN_TOUCH            UP`,
    `[ ${t}.100200] /dev/input/event2: EV_SYN       SYN_REPORT           00000000`,
  ];
}
t('sync: far second tap is tap not phantom swipe (root-cause fix)', () => {
  const r = new S.GestureReconstructor({ minX: 0, maxX: 32767, minY: 0, maxY: 32767 });
  let g1 = null, g2 = null;
  for (const l of tapLines(100, 0.25, 0.75)) { const g = r.feedLine(l); if (g) g1 = g; }
  for (const l of tapLines(200, 0.9, 0.1)) { const g = r.feedLine(l); if (g) g2 = g; }
  assert.strictEqual(g1.kind, 'tap'); assert.ok(Math.abs(g1.x1 - 0.25) < 0.01);
  assert.strictEqual(g2.kind, 'tap'); assert.ok(Math.abs(g2.x1 - 0.9) < 0.01 && Math.abs(g2.y1 - 0.1) < 0.01);
});
t('sync: swipe still swipe, slot 1 ignored', () => {
  const r = new S.GestureReconstructor({ minX: 0, maxX: 32767, minY: 0, maxY: 32767 });
  const lines = [
    '[ 1.000000] /dev/input/event2: EV_ABS ABS_MT_TRACKING_ID 00000001',
    '[ 1.000100] /dev/input/event2: EV_ABS ABS_MT_POSITION_X 00002000',
    '[ 1.000200] /dev/input/event2: EV_ABS ABS_MT_POSITION_Y 00004000',
    '[ 1.000300] /dev/input/event2: EV_SYN SYN_REPORT 00000000',
    '[ 1.200000] /dev/input/event2: EV_ABS ABS_MT_POSITION_X 00006000',
    '[ 1.200100] /dev/input/event2: EV_SYN SYN_REPORT 00000000',
    '[ 1.300000] /dev/input/event2: EV_ABS ABS_MT_TRACKING_ID ffffffff',
    '[ 1.300100] /dev/input/event2: EV_SYN SYN_REPORT 00000000',
  ];
  let g = null; for (const l of lines) { const x = r.feedLine(l); if (x) g = x; }
  assert.strictEqual(g.kind, 'swipe');
});
t('main: strip lifecycle, log file, sync diagnostic + test', () => {
  const main = fs.readFileSync(path.join(__dirname, '../app/main.js'), 'utf8');
  assert.ok(main.includes('createStrip(id)') && main.includes('closeStrip(id)'));
  assert.ok(main.includes('msrplay.log') && main.includes('windowWatchPsScript'));
  assert.ok(main.includes('[sync] master=') && main.includes('[sync-test]'));
  assert.ok(main.includes('deviceNameArg(prof)'));
  const html = fs.readFileSync(path.join(__dirname, '../app/renderer/index.html'), 'utf8');
  assert.ok(html.includes('v4') && html.includes('id="syncTestBtn"'));
  const rend = fs.readFileSync(path.join(__dirname, '../app/renderer/renderer.js'), 'utf8');
  assert.ok(!rend.includes("mk(actions, 'Control'"));
});
console.log('\nAll ' + passed + ' v3 tests passed');
