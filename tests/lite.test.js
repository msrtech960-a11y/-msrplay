'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const lite = path.join(__dirname, '..', 'dist-lite', 'MSRPlay-Lite');
const logic = require(path.join(lite, 'resources/app/lib/logic.js'));
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
ok(logic.DEFAULT_API === 28, 'default Android 9');
for (const p of logic.PERF_PRESETS) ok(p.android === 28, 'preset ' + p.id + ' Android 9');
const six = logic.perfPreset('six');
ok(six.ram === 1536 && six.cpu === 1 && six.width === 720 && six.storage === 4096, 'six preset');
ok(logic.validateSettings({}).android === 28, 'new phone Android 9');
const old = logic.normalizeInstance({ id: 'MSR-Phone-3', name: 'MSR Phone 3', settings: { android: 36, ram: 2048, cpu: 1, storage: 4096 } }, { userdataExists: true });
ok(old.settings.android === 36, 'existing Android 16 preserved, not converted');
// brands: newer + older, 34 total
ok(logic.BRAND_PROFILES.length === 34, '34 brand models');
for (const m of ['Galaxy S25','Galaxy A56','Reno13','OnePlus 13','V40','Xiaomi 15','Redmi Note 14','Realme 14','Hot 50','Spark 30','Honor 400','Phone (3a)','Pixel 9','Reno12','Galaxy S24'])
  ok(logic.BRAND_PROFILES.some(b => b.model === m), 'brand ' + m);
ok(logic.brandPropShellScript(logic.brandProfile('samsung_s25')).includes('ro.product.model=Galaxy S25'), 'brand prop script');
ok(logic.brandPropShellScript(logic.brandProfile('samsung_s25')).includes('>> $f'), 'brand prop append missing (API28)');
// package
ok(fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-28/google_apis_playstore/x86_64/system.img')), 'Android 9 image');
ok(fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-28/google_apis_playstore/x86_64/package.xml')), 'package.xml');
ok(!fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-33')), 'no Android 13');
ok(!fs.existsSync(path.join(lite, 'engine/sdk/system-images/android-36')), 'no Android 16');
// white bar, Control inside top, geometry flush full height, hide other tab
const strip = fs.readFileSync(path.join(lite, 'resources/app/renderer/strip.html'), 'utf8');
ok(strip.includes('background: #f8f9fa'), 'white bar');
ok(!strip.includes('#161e3d') && !strip.includes('#0d1328'), 'no black bar');
ok(strip.indexOf('id="controlBtn"') < strip.indexOf('title="Power"'), 'Control on top inside white bar');
for (const b of ['Power','Volume +','Camera','Zoom','Rotate','Screenshot','Settings','Back','Home','Recents'])
  ok(strip.includes('title="' + b), 'button ' + b);
const rect = logic.stripRect({ x: 0, y: 0, width: 400, height: 900 }, { x: 400, y: 40, width: 56, height: 500 });
ok(rect.height === 900 && rect.y === 0, 'bar full phone height');
ok(rect.x <= 400 && rect.x + rect.width >= 456, 'bar flush covering toolbar, no gap');
ok(logic.stripVisibility({ fgTitle: 'Android Emulator - MSR-Phone-1:5554' }) === true, 'show phone foreground');
ok(logic.stripVisibility({ fgTitle: 'Chrome - tab' }) === false, 'hide other tab');
ok(logic.stripVisibility({ fgTitle: 'Android Emulator', minimized: true }) === false, 'hide minimized');
// logo + wallpaper
ok(fs.existsSync(path.join(lite, 'resources/app/wallpaper-portrait.jpg')), 'portrait wallpaper bundled');
ok(fs.existsSync(path.join(lite, 'resources/app/icon.ico')), 'icon');
const main = fs.readFileSync(path.join(lite, 'resources/app/main.js'), 'utf8');
ok(main.includes('wallpaper-portrait.jpg'), 'default MSR wallpaper');
ok(main.includes('setWallpaper'), 'wallpaper customize');
ok(main.includes('Wallpaper sync'), 'master->followers wallpaper sync');
ok(main.includes("path.join(process.env.LOCALAPPDATA, 'MSRPlay')"), 'shared data');
console.log('lite.test.js: ' + n + ' pass');
// Regression 2026-12-26: engineStatus checked only google_apis_playstore,
// Lite ships google_apis only -> 'Engine not found' + needless download.
const mainSrc2 = fs.readFileSync(path.join(lite, 'resources/app/main.js'), 'utf8');
ok(mainSrc2.includes("imageDir(api, 'brand')") && mainSrc2.includes("imageDir(api, 'play')"), 'imageInstalled either tag');
ok(mainSrc2.includes("'MSRPlay-Lite', 'engine'"), 'nested engine candidate');
console.log('lite.test.js PASS', n);
// permanent pre-setup: fresh install must find bundled engine, no download
const mainSrc3 = fs.readFileSync(path.join(lite, 'resources/app/main.js'), 'utf8');
ok(mainSrc3.includes("imageDir(api, 'brand')") && mainSrc3.includes("imageDir(api, 'play')"), 'imageInstalled either tag');
ok(mainSrc3.includes('ANDROID_VERSIONS.some'), 'bundled engine any Android image');
ok(fs.readFileSync(path.join(lite, 'resources/app/VERSION.txt'), 'utf8').includes('Lite v5.2'), 'version v4.8');
console.log('lite permanent-setup regression PASS');
ok(mainSrc3.includes('[wallpaper]') && mainSrc3.includes('msr-logo-v4'), 'wallpaper diag+marker v2');
ok(logic.stripVisibility({ fgTitle: 'MSRPlay' }) === false, 'strip hides manager fg v51');
ok(logic.stripVisibility({ fgTitle: 'Google Chrome' }) === false, 'strip hides other app');
ok(logic.windowWatchPsScript().includes('MSR_WATCH_ERROR'), 'watcher error log');
console.log('lite strip/wallpaper regression PASS');
const logicLite = require(path.join(lite, 'resources/app/lib/logic.js'));
const bar = logicLite.stripRect({ x: 100, y: 50, width: 400, height: 900 }, { x: 500, y: 80, width: 52, height: 600 });
ok(bar.x === 498 && bar.x + bar.width >= 552 && bar.height === 900 && bar.y === 50, 'ONE bar covers Google toolbar full height');
const bar2 = logicLite.stripRect({ x: 100, y: 50, width: 400, height: 900 }, null);
ok(bar2.width >= 72 && bar2.height === 900, 'bar fallback covers toolbar');
console.log('lite one-bar regression PASS');
