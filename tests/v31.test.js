'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../app/lib/logic');
let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }
const appDir = path.join(__dirname, '..', 'app');
const read = (p) => fs.readFileSync(path.join(appDir, p), 'utf8');

t('quit kill plan: all running phones, deduped, exited skipped', () => {
  const plan = L.quitKillPlan([
    { id: 'a', port: 5554, pid: 111 },
    { id: 'b', port: 5556, pid: 222 },
    { id: 'a', port: 5554, pid: 111 }, // stopping-map duplicate
    { id: 'c', port: 5558, pid: 333, exited: true },
    null,
  ]);
  assert.strictEqual(plan.length, 2);
  assert.deepStrictEqual(plan.map((p) => p.pid), [111, 222]);
  assert.deepStrictEqual(L.quitKillPlan([]), []);
});

t('quit handler kills phones, strips, sync, watcher; hooked to close paths', () => {
  const main = read('main.js');
  assert.ok(main.includes('killAllPhonesOnQuit'));
  assert.ok(main.includes("'emu', 'kill'"), 'emu kill on quit');
  assert.ok(main.includes("'/F', '/T', '/PID'"), 'taskkill tree on quit');
  assert.ok(main.includes('stopSyncInternal()'), 'sync capture stopped');
  assert.ok(main.includes('closeStrip(id)'), 'strips closed');
  assert.ok(main.includes('watchProc.kill()'), 'window watcher killed');
  assert.ok(main.includes("mainWindow.on('close'"), 'X / Alt+F4 / taskbar close hooked');
  assert.ok(main.includes("app.on('before-quit'"), 'before-quit hooked');
  assert.ok(main.includes("app.on('window-all-closed'"), 'window-all-closed hooked');
  assert.ok(!main.includes('does not force-kill running phones'), 'old keep-alive behavior gone');
});

t('no Control anywhere in manager UI (rows/cards/menu/dashboard/help)', () => {
  for (const f of ['renderer/index.html', 'renderer/renderer.js', 'renderer/style.css']) {
    assert.ok(!/control/i.test(read(f)), f + ' must not contain Control');
  }
});

t('APK/Setting/Clone/Update/Delete stay in manager', () => {
  const r = read('renderer/renderer.js');
  for (const label of ['APK Install', 'Clone', 'Android Update', 'Delete']) {
    assert.ok(r.includes(label), label + ' stays');
  }
});

t('Control lives only on phone side bar strip', () => {
  const strip = read('renderer/strip.html');
  assert.ok(strip.includes('controlBtn'), 'strip has Control button');
  assert.ok(strip.includes('Start Control'), 'strip has Start Control');
});

console.log(passed + ' passed');
