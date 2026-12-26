'use strict';
const assert = require('assert');
const L = require('../app/lib/logic');

let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

t('sanitizeDisplayName trims/collapses', () => {
  assert.strictEqual(L.sanitizeDisplayName('  MSR   Phone  1 '), 'MSR Phone 1');
  assert.strictEqual(L.sanitizeDisplayName(''), '');
  assert.strictEqual(L.sanitizeDisplayName(null), '');
});

t('avdIdFromName slug + uniqueness', () => {
  assert.strictEqual(L.avdIdFromName('MSR Phone 1', []), 'MSR-Phone-1');
  assert.strictEqual(L.avdIdFromName('MSR Phone 1', ['MSR-Phone-1']), 'MSR-Phone-1-2');
  assert.strictEqual(L.avdIdFromName('MSR Phone 1', ['msr-phone-1', 'MSR-Phone-1-2']), 'MSR-Phone-1-3');
  assert.strictEqual(L.avdIdFromName('123 game!', []), 'MSR-123-game');
  assert.strictEqual(L.avdIdFromName('বাংলা ফোন', []), 'MSR-Phone');
  assert.ok(/^[a-zA-Z0-9._-]+$/.test(L.avdIdFromName('a/b\\c:d*e', [])));
});

t('validateSettings clamps to allowed options', () => {
  const s = L.validateSettings({ ram: 9999, cpu: 99, resolution: 'bad', storage: 1 });
  assert.strictEqual(s.ram, 4096); assert.strictEqual(s.cpu, 4);
  assert.strictEqual(s.resolution, '1080x1920'); assert.strictEqual(s.storage, 8192);
  const s2 = L.validateSettings({ ram: 6144, cpu: 2, resolution: '720x1280', storage: 16384 });
  assert.strictEqual(s2.width, 720); assert.strictEqual(s2.height, 1280); assert.strictEqual(s2.density, 420);
});

t('assignPort lowest free even port', () => {
  assert.strictEqual(L.assignPort([]), 5554);
  assert.strictEqual(L.assignPort([5554]), 5556);
  assert.strictEqual(L.assignPort([5554, 5558]), 5556);
  assert.strictEqual(L.assignPort([5555]), 5556); // odd adb port of 5554 taken
});

t('configOverrides + applyConfigOverrides', () => {
  const o = L.configOverrides({ ram: 3072, cpu: 2, resolution: '1080x2400', storage: 16384 });
  assert.strictEqual(o['hw.ramSize'], '3072');
  assert.strictEqual(o['disk.dataPartition.size'], '16384M');
  assert.strictEqual(o['PlayStore.enabled'], 'no'); // v3.4 default Brand mode
  const ini = 'avd.ini.encoding=UTF-8\nhw.ramSize=1024\ncustom.keep=me\n';
  const out = L.applyConfigOverrides(ini, o);
  assert.ok(out.includes('hw.ramSize=3072'));
  assert.ok(!out.includes('hw.ramSize=1024'));
  assert.ok(out.includes('custom.keep=me'));
  assert.ok(out.includes('hw.lcd.height=2400'));
  assert.strictEqual((out.match(/^hw\.ramSize=/gm) || []).length, 1);
});

t('avdPointerIni windows path', () => {
  const ini = L.avdPointerIni('MSR-Phone-1', 'C:\\Users\\x\\AppData\\Local\\MSRPlay\\avd');
  assert.ok(ini.includes('path=C:\\Users\\x\\AppData\\Local\\MSRPlay\\avd\\MSR-Phone-1.avd'));
  assert.ok(ini.includes('target=android-36'));
});

t('formatBytes', () => {
  assert.strictEqual(L.formatBytes(512), '512 B');
  assert.strictEqual(L.formatBytes(1536), '1.5 KB');
  assert.ok(L.formatBytes(2.5 * 1024 ** 3).endsWith('GB'));
});

console.log('\nAll ' + passed + ' tests passed');

// --- Android 16 / per-phone system config (refined spec) ---
t('default Android 16, selectable 13-16', () => {
  assert.strictEqual(L.validateSettings({}).android, 36);
  assert.strictEqual(L.validateSettings({ android: 33 }).android, 33);
  assert.strictEqual(L.validateSettings({ android: 99 }).android, 36);
  assert.strictEqual(L.systemImagePackage(36), 'system-images;android-36;google_apis_playstore;x86_64');
  assert.strictEqual(L.androidLabel(36), 'Android 16');
});
t('full system config validation', () => {
  const s = L.validateSettings({ ram: 16384, cpu: 8, storage: 65536, dpi: 480, device: 'pixel_8', resolution: 'custom', width: 9999, height: 100 });
  assert.strictEqual(s.ram, 16384); assert.strictEqual(s.cpu, 8); assert.strictEqual(s.storage, 8192); // 64GB removed v4.7
  assert.strictEqual(s.dpi, 480); assert.strictEqual(s.device, 'pixel_8');
  assert.strictEqual(s.width, 2160); assert.strictEqual(s.height, 800); // clamped
  const d = L.validateSettings({});
  assert.strictEqual(d.ram, 4096); assert.strictEqual(d.cpu, 4); assert.strictEqual(d.storage, 8192);
});
t('ramWarnings guardrails', () => {
  assert.ok(L.ramWarnings(16384, 0, 8192).length >= 1); // phone RAM > PC RAM
  assert.ok(L.ramWarnings(4096, 7000, 8192).some(w => w.includes('75%')));
  assert.strictEqual(L.ramWarnings(4096, 4096, 16384).length, 0);
});
t('avdPointerIni android target', () => {
  assert.ok(L.avdPointerIni('X', 'C:\\avd', 36).includes('target=android-36'));
  assert.ok(L.avdPointerIni('X', 'C:\\avd', 34).includes('target=android-34'));
});
console.log('Extra Android-16/config tests passed');
