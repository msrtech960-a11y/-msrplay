'use strict';
// v4.6: dark bar covers Google white toolbar EXACTLY (real toolbar
// window rect from watcher, same PID), zero gap, no white sliver,
// DIP conversion for display scaling, rects logged for diagnosis.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const emu = { x: 100, y: 50, width: 450, height: 900, pid: 42 };
// toolbar docked right of phone, shorter than phone (gap below it)
const tb = { x: 550, y: 80, width: 56, height: 520 };
let r = L.stripRect(emu, tb);
ok(r.x === 544, 'bar shifts left over white sliver, flush to phone edge');
ok(r.x + r.width >= tb.x + tb.width, 'white toolbar fully covered right');
ok(r.y === 50 && r.height === 900, 'full phone height incl gap below toolbar');
// toolbar with gap from phone: extend left to phone edge
r = L.stripRect(emu, { x: 562, y: 80, width: 56, height: 520 });
ok(r.x === 544 && r.x + r.width >= 618, 'gap between phone and toolbar covered');
// toolbar overlapping phone right edge (sliver case from screenshot)
r = L.stripRect(emu, { x: 540, y: 80, width: 56, height: 520 });
ok(r.x === 534 && r.x + r.width >= 596, 'overlapping toolbar covered, no sliver');
// fallback no toolbar
r = L.stripRect(emu, null);
ok(r.x === 544 && r.width === 70, 'fallback flush with left overlap');
// expanded panel: bar part stays over toolbar
const e = L.stripExpandedRect(emu, tb);
ok(e.x + e.width === L.stripRect(emu, tb).x + L.stripRect(emu, tb).width, 'expanded bar stays put');

// pickToolbarWindow: same PID narrow tall at right edge only
const wins = [
  { title: 'Android Emulator - MSR-Phone-3:5554', pid: 42, x: 100, y: 50, width: 450, height: 900 },
  { title: '', cls: 'Qt5152QWindowIcon', pid: 42, x: 550, y: 80, width: 56, height: 520 },
  { title: '', pid: 99, x: 552, y: 80, width: 56, height: 520 },
  { title: 'Muse', pid: 7, x: 600, y: 0, width: 900, height: 1000 },
  { title: '', pid: 42, x: 550, y: 80, width: 56, height: 100 },
];
const picked = L.pickToolbarWindow(wins, emu);
ok(picked && picked.x === 550 && picked.width === 56 && picked.height === 520, 'exact toolbar picked');
ok(L.pickToolbarWindow([], emu) === null, 'no windows -> null fallback');
ok(L.pickToolbarWindow([{ pid: 1, x: 550, y: 80, width: 56, height: 520 }], emu) === null, 'other pid rejected');

// DIP conversion (125% / 150% scaling caused gap before)
assert.deepStrictEqual(L.physicalToDipRect({ x: 550, y: 50, width: 70, height: 900 }, 1.25),
  { x: 440, y: 40, width: 56, height: 720 }); n++;
assert.deepStrictEqual(L.physicalToDipRect({ x: 100, y: 100, width: 64, height: 800 }, 1),
  { x: 100, y: 100, width: 64, height: 800 }); n++;

// watcher enumerates toolbar window: pid + class + tb rect fields
const s = L.windowWatchPsScript();
for (const k of ['GetWindowThreadProcessId', 'GetClassName', 'tbx', 'tbw', 'tbcls', 'EnumWindows']) {
  ok(s.includes(k), 'watcher ' + k);
}
// main: exact rect, DIP convert, diagnostic log, always on top
const main = fs.readFileSync(path.join(app, 'main.js'), 'utf8');
ok(main.includes('logic.stripRect(info, tb)'), 'main exact toolbar rect');
ok(main.includes('physicalToDipRect'), 'main DIP conversion');
ok(main.includes("toolbar=NOT-FOUND fallback"), 'main logs fallback rects');
ok(main.includes('[strip] '), 'strip diag log');
ok(main.includes("setAlwaysOnTop(true, 'screen-saver')"), 'bar above white toolbar');
// strip bar fills exact width; all white buttons present
const strip = fs.readFileSync(path.join(app, 'renderer/strip.html'), 'utf8');
ok(strip.includes('var(--barw'), 'bar fills exact toolbar width');
for (const a of ['zoom', 'rotate', 'screenshot', 'settings']) ok(strip.includes('data-action="' + a + '"'), 'button ' + a);
for (const k of ['26', '24', '25', '27', '4', '3', '187']) ok(strip.includes('data-key="' + k + '"'), 'key ' + k);
ok(strip.includes('id="controlBtn"'), 'Control in black bar');
// cumulative: SIM fix + shortcut in installer gen
const gen = fs.readFileSync(path.join(__dirname, '..', 'scripts/make_update_v46.py'), 'utf8');
ok(gen.includes('needsColdBootForNumber') && gen.includes('MSRPlay.lnk'), 'cumulative SIM + shortcut');
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('>v4.7<'), 'v4.7 label');
console.log('v46.test.js: ' + n + ' pass');

// v4.6: installer payload must not contain literal \n (v4.5 ParserError)
const fs46 = require('fs');
const bat46 = fs46.readFileSync(process.env.HOME + '/workspace/your_files/MSRPlay-Update-v46.bat', 'utf8');
const payload46 = bat46.split('# --- POWERSHELL PAYLOAD ---').pop();
assert.ok(!payload46.includes('\\n'), 'literal backslash-n in payload');
assert.ok(bat46.includes('MSRPlay v4.6'));
console.log('v46 installer payload clean');
