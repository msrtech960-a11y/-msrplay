// v4.4: installer verify must match current version label.
// Root cause of v4.2 [FAIL]: installer checked index.html for the old
// v4.1 label after it moved to v4.2, reporting FAIL though files wrote.
// Also: installer creates Desktop + Start Menu shortcuts.
const fs = require('fs'); const path = require('path'); const assert = require('assert');
const app = path.join(__dirname, '..', 'app'); let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
assert.strictEqual(fs.readFileSync(path.join(app, 'VERSION.txt'), 'utf8').trim(), 'MSRPlay v4.7'); n++;
ok(fs.readFileSync(path.join(app, 'renderer/index.html'), 'utf8').includes('>v4.7<'), 'v4.4 label');
const gen = fs.readFileSync(path.join(__dirname, '..', 'scripts/make_update_v45.py'), 'utf8');
ok(gen.includes('MSRPlay v4.5'), 'installer checks its version');
ok(gen.includes('[PASS]') && gen.includes('[FAIL]'), 'per-check detail');
ok(gen.includes('Desktop') && gen.includes('MSRPlay.lnk'), 'desktop shortcut');
ok(gen.includes('Start Menu') || gen.includes('Programs'), 'start menu shortcut');
ok(gen.includes('WScript.Shell'), 'shortcut via WScript.Shell');
console.log('v43.test.js', n, 'pass');
