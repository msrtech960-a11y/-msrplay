'use strict';
const assert = require('assert');
const L = require('../app/lib/logic');
let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

t('brand profiles cover requested brands', () => {
  const brands = new Set(L.BRAND_PROFILES.map((b) => b.brand));
  for (const b of ['Google', 'Samsung', 'Oppo', 'OnePlus', 'Vivo', 'Xiaomi', 'Realme', 'Infinix', 'Tecno', 'Motorola']) {
    assert.ok(brands.has(b), b);
  }
  assert.ok(L.BRAND_PROFILES.length >= 18);
});

t('validateSettings brand identity + profile screen', () => {
  const s = L.validateSettings({ device: 'samsung_s24' });
  assert.strictEqual(s.brand, 'Samsung');
  assert.strictEqual(s.model, 'Galaxy S24');
  assert.strictEqual(s.manufacturer, 'Samsung');
  assert.strictEqual(s.width, 1080); assert.strictEqual(s.height, 2340);
  const bad = L.validateSettings({ device: 'nope' });
  assert.strictEqual(bad.device, 'pixel_7');
  const old = L.validateSettings({ device: 'pixel_6', resolution: '720x1280' });
  assert.strictEqual(old.model, 'Pixel 6'); assert.strictEqual(old.width, 720);
});

t('configOverrides carries hw.device identity', () => {
  const o = L.configOverrides({ device: 'oppo_reno12', resolution: 'custom', width: 1080, height: 2412 });
  assert.strictEqual(o['hw.device.manufacturer'], 'OPPO');
  assert.strictEqual(o['hw.device.name'], 'Reno12');
  assert.strictEqual(o['hw.gsmModem'], 'yes');
});

t('performance presets', () => {
  const light = L.applyPreset({}, 'light');
  assert.strictEqual(light.ram, 2048); assert.strictEqual(light.cpu, 2);
  assert.strictEqual(light.width, 720); assert.strictEqual(light.height, 1280);
  const power = L.applyPreset({}, 'power');
  assert.strictEqual(power.ram, 8192);
  assert.strictEqual(L.validateSettings({ preset: 'light' }).preset, 'light');
  assert.strictEqual(L.validateSettings({ preset: 'x' }).preset, 'custom');
});

t('multi-phone estimate for 16GB PC', () => {
  assert.strictEqual(L.multiPhoneEstimate(16384, 2048), 6);
  assert.strictEqual(L.multiPhoneEstimate(16384, 4096), 3);
  assert.strictEqual(L.multiPhoneEstimate(16384, 8192), 1);
  assert.strictEqual(L.multiPhoneEstimate(0, 2048), 0);
});

t('launchArgs optimized + quick boot kept', () => {
  const a = L.launchArgs({ ram: 2048, cpu: 2, phoneNumber: '+8801712345678' }, 'MSR-Phone-1', 5554);
  assert.ok(a.includes('-gpu') && a.includes('host'));
  assert.ok(a.includes('-accel') && a.includes('on'));
  assert.ok(a.includes('-no-boot-anim'));
  assert.ok(!a.includes('-no-snapshot-save')); // quick boot snapshot save ON
  assert.ok(!a.includes('-no-snapshot'));
  assert.strictEqual(a[a.indexOf('-memory') + 1], '2048');
  assert.strictEqual(a[a.indexOf('-cores') + 1], '2');
  assert.strictEqual(a[a.indexOf('-phone-number') + 1], '8801712345678');
  const b = L.launchArgs({}, 'X', 5556);
  assert.ok(!b.includes('-phone-number'));
});

t('phone number sanitize', () => {
  assert.strictEqual(L.sanitizePhoneNumber('+880 1712-345678'), '+8801712345678');
  assert.strictEqual(L.sanitizePhoneNumber('123'), '');
  assert.strictEqual(L.sanitizePhoneNumber(''), '');
  assert.strictEqual(L.validateSettings({ phoneNumber: '01712345678' }).phoneNumber, '+8801712345678'); // BD local -> clean +880
});

console.log('\nAll ' + passed + ' brand/perf tests passed');
