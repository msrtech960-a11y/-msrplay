'use strict';
// v4.7: storage FATAL fix — 16GB config needed 19660MB, only 17436MB
// free on William's PC. Default 4GB হালকা / 8GB normal, shrink
// never-booted phones, disk preflight in Bengali before Start.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

assert.deepStrictEqual(L.STORAGE_OPTIONS, [4096, 8192, 16384]); n++;
ok(L.DEFAULT_STORAGE_MB === 4096 && L.NORMAL_STORAGE_MB === 8192, 'defaults 4/8');
// presets
ok(L.perfPreset('six').storage === 4096, 'six preset 4GB');
ok(L.perfPreset('light').storage === 4096, 'light preset 4GB');
ok(L.perfPreset('normal').storage === 8192, 'normal preset 8GB');
ok(L.perfPreset('power').storage === 8192, 'power preset 8GB max default');
ok(L.applyPreset({}, 'six').storage === 4096, 'applyPreset six storage');
ok(L.applyPreset({ storage: 16384 }, 'normal').storage === 8192, 'applyPreset normal storage');
// validate defaults
ok(L.validateSettings({}).storage === 8192, 'no preset -> 8GB');
ok(L.validateSettings({ preset: 'six' }).storage === 4096, 'six -> 4GB');
ok(L.validateSettings({ preset: 'light' }).storage === 4096, 'light -> 4GB');
ok(L.validateSettings({ storage: 65536 }).storage === 8192, '64GB gone');
ok(L.validateSettings({ storage: 16384 }).storage === 16384, 'explicit 16 kept');
// shrink never-booted only
const big = { id: 'MSR-Phone-2', name: 'MSR Phone 2', settings: { storage: 16384 } };
let r = L.normalizeInstance(big, { userdataExists: false });
ok(r.settings.storage === 4096 && r.storageShrunk, 'never-booted 16GB shrinks to 4GB');
ok(L.configOverrides(r.settings)['disk.dataPartition.size'] === '4096M', 'config 4096M');
r = L.normalizeInstance(big, { userdataExists: true });
ok(r.settings.storage === 16384 && !r.storageShrunk, 'booted phone untouched');
r = L.normalizeInstance({ settings: { storage: 4096 } }, { userdataExists: false });
ok(r.settings.storage === 4096 && !r.storageShrunk, 'already 4GB no shrink');
// disk need / preflight (William log numbers)
ok(L.diskNeedMB(16384, false) >= 19660 - 100, '16GB need ~19.2GB like log');
ok(L.diskNeedMB(4096, false) === Math.ceil(4096 * 1.2), '4GB need');
ok(L.diskNeedMB(16384, true) === 512, 'booted headroom only');
let d = L.diskPreflight({ storageMB: 4096, userdataExists: false, freeMB: 17436 });
ok(d.ok, 'shrunk 4GB fits his 17GB free');
d = L.diskPreflight({ storageMB: 16384, userdataExists: false, freeMB: 17436 });
ok(!d.ok && d.message.includes('জায়গা কম') && d.message.includes('19.2 GB') && d.message.includes('17 GB'), 'Bengali message with need/have: ' + d.message);
d = L.diskPreflight({ storageMB: 16384, userdataExists: true, freeMB: 17436 });
ok(d.ok, 'booted big phone starts');
// main wiring
const main = fs.readFileSync(path.join(app, 'main.js'), 'utf8');
for (const k of ['userdataExists', 'diskPreflight', 'freeDiskMB', 'statfsSync', 'storageShrunk']) {
  ok(main.includes(k), 'main ' + k);
}
// renderer form: 4/8/16 only, 4 default হালকা
const idx = fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8');
ok(idx.includes('<option value="4096" selected>4 GB (হালকা)</option>'), '4GB default selected');
ok(!idx.includes('32768') && !idx.includes('65536'), '32/64 options gone');
const ren = fs.readFileSync(path.join(app, 'renderer/renderer.js'), 'utf8');
ok(ren.includes("s.storage || 4096"), 'renderer default 4GB');
ok(ren.includes('pr.storage'), 'preset sets storage in form');
// cumulative + version
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(idx.includes('>v4.7<'), 'v4.7 label');
ok(main.includes('shutdownAndQuit') && main.includes('phoneAction'), 'cumulative quit+strip');
console.log('v47.test.js: ' + n + ' pass');
