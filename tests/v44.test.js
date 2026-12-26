const assert = require('assert');
const L = require('../app/lib/logic');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
t('cold boot when number never applied', () => {
  assert.strictEqual(L.needsColdBootForNumber({ settings: { phoneNumber: '+8801712345678' } }), true);
});
t('no cold boot when applied matches', () => {
  assert.strictEqual(L.needsColdBootForNumber({ settings: { phoneNumber: '01712345678' }, appliedPhoneNumber: '8801712345678' }), false);
});
t('cold boot when number changed', () => {
  assert.strictEqual(L.needsColdBootForNumber({ settings: { phoneNumber: '+8801812345678' }, appliedPhoneNumber: '8801712345678' }), true);
});
t('no number no cold boot', () => {
  assert.strictEqual(L.needsColdBootForNumber({ settings: {} }), false);
});
t('launchArgs cold adds -no-snapshot-load + digits number', () => {
  const a = L.launchArgs({ phoneNumber: '+880 1712-345678' }, 'MSR-Phone-1', 5554, { coldBoot: true });
  assert.ok(a.includes('-no-snapshot-load'));
  assert.strictEqual(a[a.indexOf('-phone-number') + 1], '8801712345678');
  const b = L.launchArgs({ phoneNumber: '+8801712345678' }, 'MSR-Phone-1', 5554);
  assert.ok(!b.includes('-no-snapshot-load'));
});
t('parseLine1Number dumpsys variants', () => {
  assert.strictEqual(L.parseLine1Number('mLine1Number=+8801712345678'), '8801712345678');
  assert.strictEqual(L.parseLine1Number('line1Number: 15551234567'), '15551234567');
  assert.strictEqual(L.parseLine1Number('nothing here'), '');
});
t('line1Matches suffix + mismatch', () => {
  assert.ok(L.line1Matches('8801712345678', '01712345678'.replace(/^0/, '880')));
  assert.ok(!L.line1Matches('8801712345678', '15551234567'));
  assert.ok(!L.line1Matches('8801712345678', ''));
});
console.log(n + ' pass');
