'use strict';
// v4.1: emulator -phone-number must be decimal digits only.
// William v4 log 2026-12-26: exit code 2 "Phone number should be all
// decimal digits" because +880 pretty number was passed to emulator.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// digits-only conversion for every input format
assert.strictEqual(L.emulatorPhoneNumber('+880 1712-345678'), '8801712345678'); n++;
assert.strictEqual(L.emulatorPhoneNumber('+8801712345678'), '8801712345678'); n++;
assert.strictEqual(L.emulatorPhoneNumber('01712-345678'), '8801712345678'); n++;
assert.strictEqual(L.emulatorPhoneNumber('01712345678'), '8801712345678'); n++;
assert.strictEqual(L.emulatorPhoneNumber('008801712345678'), '8801712345678'); n++;
assert.strictEqual(L.emulatorPhoneNumber('+1 555-123-4567'), '15551234567'); n++;
assert.strictEqual(L.emulatorPhoneNumber(''), ''); n++;
assert.strictEqual(L.emulatorPhoneNumber('123'), ''); n++;
ok(/^[0-9]+$/.test(L.emulatorPhoneNumber('+880 1712-345678')), 'digits only, no plus/space/dash');

// launch args carry digits only; stored/display stays pretty +880
const args = L.launchArgs({ phoneNumber: '+880 1712-345678' }, 'MSR-Phone-1', 5556);
const i = args.indexOf('-phone-number');
ok(i >= 0 && args[i + 1] === '8801712345678', 'launch -phone-number digits only');
const args2 = L.launchArgs({ phoneNumber: '01712-345678' }, 'MSR-Phone-1', 5556);
ok(args2[args2.indexOf('-phone-number') + 1] === '8801712345678', 'local format digits only');
ok(!L.launchArgs({}, 'MSR-Phone-1', 5556).includes('-phone-number'), 'no number, no arg');
assert.strictEqual(L.sanitizePhoneNumber('01712-345678'), '+8801712345678'); n++;
assert.strictEqual(L.formatPhoneNumber('01712345678'), '+880 1712-345678'); n++;

// existing phone records repaired on load (normalizeInstance -> validate)
const old = L.normalizeInstance({ id: 'x', settings: { phoneNumber: '+880 1712-345678' } });
assert.strictEqual(old.settings.phoneNumber, '+8801712345678'); n++;
const oldArgs = L.launchArgs(old.settings, 'MSR-Phone-1', 5556);
ok(oldArgs[oldArgs.indexOf('-phone-number') + 1] === '8801712345678', 'old record launches digits only');

// version markers
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('>v4.7<'), 'v4.2 label');

console.log('v41.test.js: ' + n + ' pass');
