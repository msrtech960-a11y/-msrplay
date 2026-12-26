const assert = require('assert');
const fs = require('fs');
const path = require('path');
const logic = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
const html = fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(app, 'renderer/renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(app, 'main.js'), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 1. No Play Store mode option in create/Setting UI
ok(!html.includes('brandModeChoice'), 'no brandModeChoice radios');
ok(!html.includes('Play Store Mode') && !html.includes('>Play Store<'), 'no Play Store option label');
ok(html.includes('fDevice'), 'brand/model picker stays');
ok(!renderer.includes('currentBrandMode'), 'renderer mode picker removed');

// 2. New phone defaults Brand mode; existing mode preserved
assert.strictEqual(logic.validateSettings({}).brandMode, 'brand'); n++;
assert.strictEqual(logic.validateSettings({ brandMode: 'play' }).brandMode, 'play'); n++;
assert.strictEqual(logic.validateSettings({ brandMode: 'brand' }).brandMode, 'brand'); n++;
ok(main.includes("brandMode: inst.settings.brandMode || 'play'"), 'update keeps existing mode/data');
ok(renderer.includes("editingId ?"), 'edit preserves, create defaults brand');

// 3. Quit kills all phones incl. adopted (proc null)
const plan = logic.quitKillPlan([
  { id: 'a', port: 5554, pid: 111, exited: false },
  { id: 'b', port: 5556, pid: null, exited: false }, // adopted
  { id: 'c', port: 5558, pid: 333, exited: true },
]);
assert.deepStrictEqual(plan.map(p => p.id), ['a', 'b']); n++;
ok(main.includes('exited: !!(e.proc && e.proc.exitCode !== null)'), 'adopted phone not marked exited');
ok(main.includes("mainWindow.on('close'") && main.includes("app.on('before-quit'") && main.includes('shutdownAndQuit'), 'all close paths quit-kill');
ok(main.includes("'emu', 'kill'") && main.includes('taskkill.exe'), 'emu kill + force kill');

// 4. Version marker
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(html.includes('v4'), 'v4 label');

console.log('v34.test.js: ' + n + ' pass');
