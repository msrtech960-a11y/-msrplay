'use strict';
// v4.2: ONE side bar. Google white toolbar is a separate window right
// of the phone; dark bar covers it exactly. Strip hides when another
// app is foreground. White-toolbar buttons live in dark bar.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }

// position: x = phone right edge (toolbar start), covers 56-64px toolbar
const emu = { x: 100, y: 50, width: 450, height: 900 };
const r = L.stripRect(emu);
assert.strictEqual(r.x, 544); n++;
assert.strictEqual(r.y, 50); n++;
assert.strictEqual(r.height, 900); n++;
ok(r.width >= 64, 'bar covers white toolbar fully');
ok(r.x + r.width >= 550 + 56, 'no white sliver visible');
// expanded: bar part stays over toolbar
const e = L.stripExpandedRect(emu);
assert.strictEqual(e.x + e.width, r.x + r.width); n++;
ok(e.width > r.width, 'panel opens left of bar');

// visibility: foreground rules
ok(L.stripVisibility({ fgTitle: 'Android Emulator - MSR-Phone-1:5554' }), 'phone fg shows');
ok(L.stripVisibility({ fgTitle: 'MSRPlay Control' }), 'strip click shows');
ok(!L.stripVisibility({ fgTitle: 'Muse' }), 'other app hides');
ok(!L.stripVisibility({ fgTitle: 'MSRPlay' }), 'manager fg hides strip');
ok(!L.stripVisibility({ fgTitle: '' }), 'no fg hides');
ok(!L.stripVisibility({ fgTitle: 'Android Emulator - X:5554', minimized: true }), 'minimized hides');

// watcher reports foreground title
const s = L.windowWatchPsScript();
ok(s.includes('GetForegroundWindow') && s.includes('fgTitle'), 'watcher fgTitle');

// main gates show on visibility, expanded rect, phoneAction
const main = fs.readFileSync(path.join(app, 'main.js'), 'utf8');
ok(main.includes('logic.stripVisibility'), 'main visibility gate');
ok(main.includes('logic.stripExpandedRect'), 'main expanded rect');
ok(main.includes("handle('msr:phoneAction', phoneAction)"), 'phoneAction ipc');
ok(main.includes("'emu', 'rotate'"), 'rotate action');
ok(main.includes('screencap'), 'screenshot action');
ok(main.includes('android.settings.SETTINGS'), 'settings action');
ok(main.includes('layout.cells[idx].width - logic.STRIP_W'), 'grid reserves bar width');

// strip buttons: all white-toolbar functions in dark bar
const strip = fs.readFileSync(path.join(app, 'renderer/strip.html'), 'utf8');
for (const a of ['zoom', 'rotate', 'screenshot', 'settings']) {
  ok(strip.includes('data-action="' + a + '"'), 'strip button ' + a);
}
for (const k of ['26', '24', '25', '27', '4', '3', '187']) {
  ok(strip.includes('data-key="' + k + '"'), 'strip key ' + k);
}
ok(strip.includes('id="controlBtn"'), 'Control on top of bar');

// version markers
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('>v4.7<'), 'v4.2 label');

console.log('v42.test.js: ' + n + ' pass');
