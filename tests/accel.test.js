'use strict';
const assert = require('assert');
const L = require('../app/lib/logic');
let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

t('isAccelError detects William screenshot lines', () => {
  assert.ok(L.isAccelError('[emulator] ERROR | x86_64 emulation currently requires hardware acceleration!'));
  assert.ok(L.isAccelError('CPU acceleration status: Android Emulator hypervisor driver is not installed on this machine'));
  assert.ok(!L.isAccelError('Ok: Disk space requirements to run avd are met'));
});
t('parseAccelCheck WHPX usable', () => {
  const r = L.parseAccelCheck('accel:\n0\nWHPX(10.0.22631) is installed and usable.\naccel');
  assert.strictEqual(r.usable, true); assert.strictEqual(r.provider, 'WHPX');
});
t('parseAccelCheck not installed', () => {
  const r = L.parseAccelCheck('accel:\n3\nAndroid Emulator hypervisor driver is not installed');
  assert.strictEqual(r.usable, false);
});
t('accelFixPsScript enables WHPX features', () => {
  const s = L.accelFixPsScript();
  assert.ok(s.includes('HypervisorPlatform'));
  assert.ok(s.includes('VirtualMachinePlatform'));
  assert.ok(s.includes('hypervisorlaunchtype auto'));
});
t('accelVerdict on/off/unknown labels', () => {
  assert.strictEqual(L.accelVerdict({ checked: true, usable: true, provider: 'WHPX' }).state, 'on');
  assert.ok(L.accelVerdict({ checked: true, usable: true, provider: 'WHPX' }).label.includes('চালু আছে'));
  assert.strictEqual(L.accelVerdict({ checked: true, usable: false }).state, 'off');
  assert.ok(L.accelVerdict({ checked: true, usable: false }).label.includes('বন্ধ আছে'));
  assert.strictEqual(L.accelVerdict({ checked: false }).state, 'unknown');
  assert.strictEqual(L.accelVerdict(null).state, 'unknown');
});
console.log(passed + ' accel tests passed');
