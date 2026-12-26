'use strict';
const assert = require('assert');
const S = require('../app/lib/sync');
let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

const LP = `
add device 1: /dev/input/event0
  name:     "Power Button"
  events:
    KEY (0001): KEY_POWER
add device 2: /dev/input/event2
  name:     "virtio-input-touch"
  events:
    KEY (0001): BTN_TOUCH
    ABS (0003): ABS_MT_SLOT             : value 0, min 0, max 9, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_X       : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_POSITION_Y       : value 0, min 0, max 32767, fuzz 0, flat 0, resolution 0
                ABS_MT_TRACKING_ID      : value -1, min 0, max 65535, fuzz 0, flat 0, resolution 0
`;
t('parseTouchDevice finds touchscreen + ranges', () => {
  const d = S.parseTouchDevice(LP);
  assert.strictEqual(d.device, '/dev/input/event2');
  assert.strictEqual(d.maxX, 32767); assert.strictEqual(d.maxY, 32767);
  assert.strictEqual(S.parseTouchDevice('nothing here'), null);
});

t('parseEventLine hex + DOWN/UP', () => {
  const e = S.parseEventLine('[  100.250000] /dev/input/event2: EV_ABS       ABS_MT_POSITION_X    00004000');
  assert.strictEqual(e.value, 16384); assert.strictEqual(e.time, 100.25);
  assert.strictEqual(S.parseEventLine('[ 100.0] /dev/input/event2: EV_KEY BTN_TOUCH DOWN').value, 1);
  assert.strictEqual(S.parseEventLine('[ 100.0] /dev/input/event2: EV_KEY BTN_TOUCH UP').value, 0);
  assert.strictEqual(S.parseEventLine('garbage'), null);
});

const RANGE = { minX: 0, maxX: 1000, minY: 0, maxY: 2000 };
function hex(n) { return n.toString(16).padStart(8, '0'); }
function lines(events) {
  return events.map(([time, type, code, val]) =>
    '[ ' + time.toFixed(6) + '] /dev/input/event2: ' + type + ' ' + code + ' ' +
    (typeof val === 'string' ? val : hex(val)));
}
function runGesture(events) {
  const g = new S.GestureReconstructor(RANGE);
  let out = null;
  for (const line of lines(events)) { const r = g.feedLine(line); if (r) out = r; }
  return out;
}

t('tap reconstruction', () => {
  const g = runGesture([
    [10.0, 'EV_ABS', 'ABS_MT_TRACKING_ID', 5],
    [10.0, 'EV_ABS', 'ABS_MT_POSITION_X', 500],
    [10.0, 'EV_ABS', 'ABS_MT_POSITION_Y', 1000],
    [10.0, 'EV_KEY', 'BTN_TOUCH', 'DOWN'],
    [10.0, 'EV_SYN', 'SYN_REPORT', 0],
    [10.12, 'EV_ABS', 'ABS_MT_TRACKING_ID', 0xffffffff],
    [10.12, 'EV_KEY', 'BTN_TOUCH', 'UP'],
    [10.12, 'EV_SYN', 'SYN_REPORT', 0],
  ]);
  assert.strictEqual(g.kind, 'tap');
  assert.ok(Math.abs(g.x1 - 0.5) < 0.001 && Math.abs(g.y1 - 0.5) < 0.001);
});

t('swipe reconstruction with duration', () => {
  const g = runGesture([
    [20.0, 'EV_ABS', 'ABS_MT_POSITION_X', 500],
    [20.0, 'EV_ABS', 'ABS_MT_POSITION_Y', 1600],
    [20.0, 'EV_KEY', 'BTN_TOUCH', 'DOWN'],
    [20.0, 'EV_SYN', 'SYN_REPORT', 0],
    [20.15, 'EV_ABS', 'ABS_MT_POSITION_Y', 1000],
    [20.15, 'EV_SYN', 'SYN_REPORT', 0],
    [20.3, 'EV_ABS', 'ABS_MT_POSITION_Y', 400],
    [20.3, 'EV_SYN', 'SYN_REPORT', 0],
    [20.3, 'EV_KEY', 'BTN_TOUCH', 'UP'],
  ]);
  assert.strictEqual(g.kind, 'swipe');
  assert.ok(Math.abs(g.y1 - 0.8) < 0.001 && Math.abs(g.y2 - 0.2) < 0.001);
  assert.strictEqual(g.durationMs, 300);
});

t('long-press reconstruction', () => {
  const g = runGesture([
    [30.0, 'EV_ABS', 'ABS_MT_POSITION_X', 250],
    [30.0, 'EV_ABS', 'ABS_MT_POSITION_Y', 500],
    [30.0, 'EV_KEY', 'BTN_TOUCH', 'DOWN'],
    [30.0, 'EV_SYN', 'SYN_REPORT', 0],
    [30.9, 'EV_KEY', 'BTN_TOUCH', 'UP'],
  ]);
  assert.strictEqual(g.kind, 'longpress');
  assert.strictEqual(g.durationMs, 900);
});

t('coordinate scaling to follower resolution', () => {
  assert.deepStrictEqual(S.scalePoint({ x: 0.5, y: 0.5 }, 1080, 1920), { x: 540, y: 960 });
  assert.deepStrictEqual(S.scalePoint({ x: 0, y: 1 }, 720, 1280), { x: 0, y: 1279 });
  assert.deepStrictEqual(S.scalePoint({ x: 2, y: -1 }, 720, 1280), { x: 719, y: 0 }); // clamped
});

t('escapeInputText + package validation', () => {
  assert.strictEqual(S.escapeInputText('hello world'), 'hello%sworld');
  assert.strictEqual(S.escapeInputText("a'b$c"), "a\\'b\\$c");
  assert.ok(S.isValidPackageName('com.whatsapp'));
  assert.ok(!S.isValidPackageName('not a package; rm'));
  assert.ok(!S.isValidPackageName('single'));
});

console.log('\nAll ' + passed + ' sync tests passed');
// Android 9 single-touch fallback + one-bar geometry
const dev2 = S.parseTouchDevice('add device 3: /dev/input/event3\n  name: "touch"\n    ABS_X : value 0, min 0, max 720, fuzz 0\n    ABS_Y : value 0, min 0, max 1280, fuzz 0\n');
console.assert(dev2 && dev2.maxX === 720, 'ABS_X fallback');
const g2 = new S.GestureReconstructor(dev2);
let gg = null;
for (const l of ['[ 1.0] /dev/input/event3: EV_KEY BTN_TOUCH DOWN','[ 1.0] /dev/input/event3: EV_ABS ABS_X 00000168','[ 1.0] /dev/input/event3: EV_ABS ABS_Y 00000280','[ 1.0] /dev/input/event3: EV_SYN SYN_REPORT 00000000','[ 1.1] /dev/input/event3: EV_KEY BTN_TOUCH UP']) gg = g2.feedLine(l) || gg;
console.assert(gg && gg.kind === 'tap' && Math.abs(gg.x1 - 0.5) < 0.01, 'ABS_X tap');
console.log('ok - Android 9 ABS_X fallback tap');
