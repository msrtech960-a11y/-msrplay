const assert = require('assert');
const fs = require('fs');
const path = require('path');
const logic = require('../app/lib/logic');
const app = path.join(__dirname, '..', 'app');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const M = logic.installerKillMatch;

// 1. MSRPlay manager + engine emulators match (path or command line)
ok(M({ name: 'MSRPlay.exe', path: 'C:\\Users\\msr\\Downloads\\MSRPlay-Windows-v2\\MSRPlay\\MSRPlay.exe' }), 'manager matches');
ok(M({ name: 'MSRPlay.exe', path: '', commandLine: '"C:\\x\\MSRPlay\\MSRPlay.exe" --type=renderer' }), 'electron child matches via cmdline');
ok(M({ name: 'emulator.exe', path: 'C:\\Users\\msr\\Downloads\\MSRPlay-Windows-v2\\MSRPlay\\engine\\sdk\\emulator\\emulator.exe' }), 'engine emulator matches');
ok(M({ name: 'qemu-system-x86_64.exe', path: 'C:\\x\\MSRPlay\\engine\\sdk\\emulator\\qemu\\windows-x86_64\\qemu-system-x86_64.exe' }), 'qemu matches');
ok(M({ name: 'qemu-system-x86_64-headless.exe', commandLine: 'qemu -avd MSR-Phone-1 -datadir C:\\Users\\msr\\AppData\\Local\\MSRPlay\\avd' }), 'qemu headless matches via cmdline');
ok(M({ name: 'EMULATOR.EXE', path: 'D:\\MSRPLAY\\engine\\emulator.exe' }), 'case-insensitive');

// 2. LDPlayer and other emulators NEVER match
ok(!M({ name: 'dnplayer.exe', path: 'C:\\LDPlayer\\LDPlayer9\\dnplayer.exe' }), 'LDPlayer dnplayer untouched');
ok(!M({ name: 'LDPlayer.exe', path: 'C:\\LDPlayer\\LDPlayer9\\LDPlayer.exe' }), 'LDPlayer untouched');
ok(!M({ name: 'ldconsole.exe', path: 'C:\\LDPlayer\\LDPlayer9\\ldconsole.exe' }), 'ldconsole untouched');
ok(!M({ name: 'emulator.exe', path: 'C:\\Users\\msr\\AppData\\Local\\Android\\Sdk\\emulator\\emulator.exe' }), 'Android Studio emulator untouched');
ok(!M({ name: 'qemu-system-x86_64.exe', path: 'C:\\Program Files\\qemu\\qemu-system-x86_64.exe' }), 'plain qemu untouched');
ok(M({ name: 'MSRPlay.exe', path: 'C:\\Other\\MSRPlay.exe' }), 'another MSRPlay copy elsewhere also closed');
ok(!M({ name: 'chrome.exe', path: 'C:\\x\\MSRPlay\\chrome.exe' }), 'unrelated process in folder untouched');
ok(!M(null) && !M({}) && !M({ name: 'emulator.exe' }), 'empty/no-path never matches');

// 3. Kill plan: manager first, then phones; others excluded
const plan = logic.installerKillPlan([
  { name: 'qemu-system-x86_64.exe', pid: 30, path: 'C:\\MSRPlay\\engine\\qemu-system-x86_64.exe' },
  { name: 'dnplayer.exe', pid: 40, path: 'C:\\LDPlayer\\dnplayer.exe' },
  { name: 'MSRPlay.exe', pid: 10, path: 'C:\\MSRPlay\\MSRPlay.exe' },
  { name: 'emulator.exe', pid: 20, path: 'C:\\MSRPlay\\engine\\sdk\\emulator\\emulator.exe' },
]);
assert.deepStrictEqual(plan.map(p => p.pid), [10, 20, 30]); n++;

// 4. Version marker v4
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('v4'), 'v4 label');

console.log('v35.test.js: ' + n + ' pass');
