const assert = require('assert');
const logic = require('../app/lib/logic');
// bar hides over manager, shows on phone/strip
assert.strictEqual(logic.stripVisibility({ fgTitle: 'MSRPlay' }), false);
assert.strictEqual(logic.stripVisibility({ fgTitle: 'MSRPlay Control' }), true);
assert.strictEqual(logic.stripVisibility({ fgTitle: 'Android Emulator - MSR-Phone-1:5554' }), true);
assert.strictEqual(logic.stripVisibility({ fgTitle: 'Google Chrome' }), false);
assert.strictEqual(logic.stripVisibility({ fgTitle: 'MSRPlay', minimized: true }), false);
// faster watcher
assert.ok(logic.windowWatchPsScript().includes('Start-Sleep -Milliseconds 60'));
// clipboard
assert.strictEqual(logic.clipDecode(logic.clipEncode('msrtechofficial@gmail.com')), 'msrtechofficial@gmail.com');
assert.strictEqual(logic.clipDecode(logic.clipEncode('বাংলা text')), 'বাংলা text');
assert.strictEqual(logic.clipShouldPush('a@b.com', ''), true);
assert.strictEqual(logic.clipShouldPush('a@b.com', 'a@b.com'), false);
assert.strictEqual(logic.clipShouldPush('', ''), false);
assert.strictEqual(logic.clipShouldPull('phone text', 'pc', ''), true);
assert.strictEqual(logic.clipShouldPull('same', 'same', ''), false);
assert.strictEqual(logic.clipShouldPull('echo', 'pc', 'echo'), false);
console.log('v51 PASS');
