'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const logic = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0; const ok = (c, msg) => { assert.ok(c, msg); n++; };
// screenshot title 2026-12-25 22:23
assert.deepStrictEqual(logic.parseEmulatorTitle('Android Emulator - MSR-Phone-1:5556'), { id: 'MSR-Phone-1', port: 5556 }); n++;
assert.deepStrictEqual(logic.parseEmulatorTitle('Android Emulator - MSR Phone 2:5554 '), { id: 'MSR Phone 2', port: 5554 }); n++;
ok(logic.parseEmulatorTitle('LDPlayer') === null, 'non-emulator title rejected');
ok(logic.parseEmulatorTitle('') === null, 'empty title rejected');
// strip covers toolbar + empty gap below: full window height, right edge
const r = logic.stripRect({ x: 100, y: 50, width: 460, height: 980 });
ok(r.y === 50 && r.height === 980, 'strip full phone height incl gap below toolbar');
ok(r.x === 554 && r.width >= 70, 'v4.2 strip over white toolbar outside phone right edge');
// watcher script: explicit delegate + console flush + heartbeat
const w = logic.windowWatchPsScript();
ok(w.includes('MsrWatch+EnumProc') && w.includes('[Console]::WriteLine') && w.includes('MSR_TICK'), 'watcher flush delegate');
ok(!w.includes('Write-Output'), 'no Write-Output swallow risk');
// quit fallback matches only MSRPlay engine emulators
const q = logic.quitKillPsScript();
ok(q.includes('qemu-system-x86_64') && q.includes('MSRPlay') && !q.includes('MSRPlay.exe'), 'quit kill path-scoped');
// main wiring
const main = fs.readFileSync(path.join(app, 'main.js'), 'utf8');
ok(main.includes('parseEmulatorTitle(info.title)'), 'main uses tolerant title parse');
ok(main.includes('quitKillPsScript()'), 'quit fallback wired');
ok(main.includes('transparent: false'), 'strip opaque');
ok(main.includes('watchRestarts'), 'watcher auto-restart');
ok(main.includes("google_apis', 'x86_64', 'system.img'"), 'bundled brand image counts');
// version + Control only on strip
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('>v4.7<'), 'v4 label');
const mgr = fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8') + fs.readFileSync(path.join(app, 'renderer/renderer.js'), 'utf8');
ok(!/controlBtn|Control button/.test(mgr), 'no Control button in manager');
ok(fs.readFileSync(path.join(app, 'renderer/strip.html'), 'utf8').includes('controlBtn'), 'Control on strip');
console.log('v4.test.js: ' + n + ' pass');
// ৬ ফোন হালকা Mode (LDPlayer runs 6 on 16GB — MSRPlay must too)
const six = logic.perfPreset('six');
ok(six && six.ram === 1536 && six.cpu === 1 && six.width === 720 && six.height === 1280 && six.dpi === 240 && six.android === 33, 'six preset spec');
ok(logic.multiPhoneEstimate(16384, 1536) >= 6, '16GB PC fits 6 phones at 1.5GB');
const applied = logic.validateSettings(logic.applyPreset({}, 'six'));
ok(applied.ram === 1536 && applied.android === 33 && applied.preset === 'six' && applied.brandMode === 'brand', 'six preset validates brand Android 13');
ok(logic.lightModeAdbCommands().length === 3 && logic.lightModeAdbCommands().every(c => c.includes('0')), 'animations off commands');
ok(fs.readFileSync(path.join(app,'renderer/index.html'),'utf8').includes('৬ ফোন হালকা Mode'), 'six label in UI');
ok(main.includes('lightModeAdbCommands()'), 'animations off on boot wired');
console.log('v4 six-mode: 6 more pass');
// Mobile Data mode + SIM number + clean UI
ok(logic.validateSettings({ mobileData: true }).mobileData === true, 'mobileData persists');
ok(logic.mobileDataAdbCommands(true).some(c => c.join(' ') === 'shell svc wifi disable'), 'data on: wifi off');
ok(logic.mobileDataAdbCommands(true).some(c => c.join(' ') === 'shell svc data enable'), 'data on: data enable');
ok(logic.mobileDataAdbCommands(false).some(c => c.join(' ') === 'shell svc wifi enable'), 'data off: wifi back');
ok(logic.launchArgs({ phoneNumber: '01712345678' }, 'X', 5554).join(' ').includes('-phone-number 8801712345678'), 'sim number digits-only in launch');
const html4 = fs.readFileSync(path.join(app,'renderer/index.html'),'utf8');
ok(html4.includes('Data চালু') && html4.includes('SIM Number') && html4.includes('আসল SIM check'), 'data toggle + sim + honest note in UI');
ok(main.includes('mobileDataAdbCommands') && main.includes('telephony.registry'), 'data apply + line1 verify on boot');
console.log('v4 data-mode: 8 more pass');
// Strip flush attached: zero gap, full height, covers Google toolbar+gap
for (const rect of [{x:0,y:0,width:460,height:980},{x:960,y:40,width:480,height:1000},{x:100,y:0,width:340,height:700}]) {
  const sr = logic.stripRect(rect);
  ok(sr.x === rect.x + rect.width - 6, 'v4.2 strip starts at emulator right edge over white toolbar, zero gap');
  ok(sr.y === rect.y && sr.height === rect.height, 'strip full window height');
  ok(sr.width >= 70 && sr.width <= 76, 'strip covers toolbar width fully');
}
ok(logic.windowWatchPsScript().includes('Milliseconds 150'), 'strip follows move/resize fast');
console.log('v4 strip-flush: 10 more pass');
