'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const lite = path.join(__dirname, '..', 'dist-lite', 'MSRPlay-Lite');
const logic = require(path.join(lite, 'resources/app/lib/logic.js'));
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

ok(logic.DEFAULT_API === 33, 'default Android 13');
for (const p of logic.PERF_PRESETS) ok(p.android === 33, 'preset ' + p.id + ' Android 13');
const six = logic.perfPreset('six');
ok(six.ram === 1536 && six.cpu === 1 && six.width === 720 && six.height === 1280 && six.storage === 4096, 'six preset 1.5GB/1core/720p/4GB');
const applied = logic.applyPreset({}, 'six');
ok(applied.android === 33 && applied.ram === 1536, 'apply six');
// existing Android 16 phone preserved, never silently converted
const old = logic.normalizeInstance({ id: 'MSR-Phone-3', name: 'MSR Phone 3', settings: { android: 36, ram: 2048, cpu: 1, storage: 4096 } }, { userdataExists: true });
ok(old.settings.android === 36, 'existing Android 16 preserved');
const fresh = logic.validateSettings({});
ok(fresh.android === 33, 'new phone defaults Android 13');
// package contents
ok(fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-33/google_apis/x86_64/system.img')), 'Android 13 brand image inside');
ok(!fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-36')), 'no Android 16 image');
ok(!fs.existsSync(path.join(lite, 'engine/sdk/platforms/android-36')), 'no android-36 platform');
ok(fs.existsSync(path.join(lite, 'MSRPlay.exe')), 'exe');
ok(fs.readFileSync(path.join(lite, 'resources/app/VERSION.txt'), 'utf8').includes('Lite'), 'VERSION Lite');
const renderer = fs.readFileSync(path.join(lite, 'resources/app/renderer/renderer.js'), 'utf8');
ok(renderer.includes("setPreset('six')"), 'create defaults six preset');
ok(renderer.includes('Lite-এ চলবে না'), 'Android 16 warn in UI');
const main = fs.readFileSync(path.join(lite, 'resources/app/main.js'), 'utf8');
ok(main.includes('Lite-এ চলবে না বন্ধু'), 'start warn Android 16');
ok(main.includes("path.join(process.env.LOCALAPPDATA, 'MSRPlay')"), 'shared data root');
console.log('lite.test.js: ' + n + ' pass');
