'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const logic = require('../app/lib/logic');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('clone names Copy, Copy 2, Copy 3', () => {
  assert.deepStrictEqual(logic.cloneNames('MSR Phone 1', 3, ['MSR Phone 1']),
    ['MSR Phone 1 Copy', 'MSR Phone 1 Copy 2', 'MSR Phone 1 Copy 3']);
});
t('clone names skip existing', () => {
  assert.deepStrictEqual(
    logic.cloneNames('MSR Phone 1', 3, ['MSR Phone 1', 'MSR Phone 1 Copy', 'msr phone 1 copy 3']),
    ['MSR Phone 1 Copy 2', 'MSR Phone 1 Copy 4', 'MSR Phone 1 Copy 5']);
});
t('clone count clamped 1..20', () => {
  assert.strictEqual(logic.clampCloneCount(0), 1);
  assert.strictEqual(logic.clampCloneCount(8), 8);
  assert.strictEqual(logic.clampCloneCount(99), 20);
  assert.strictEqual(logic.clampCloneCount('x'), 1);
});
t('clone plan unique names and ids', () => {
  const plan = logic.clonePlan('MSR Phone 1', 6, ['MSR Phone 1'], ['MSR-Phone-1']);
  assert.strictEqual(plan.length, 6);
  assert.strictEqual(new Set(plan.map((p) => p.name)).size, 6);
  assert.strictEqual(new Set(plan.map((p) => p.id.toLowerCase())).size, 6);
  assert.ok(plan.every((p) => /^[a-zA-Z][a-zA-Z0-9._-]*$/.test(p.id)));
});
t('guardrail warns large batch vs RAM/disk, silent small', () => {
  const pc16 = 16 * 1024;
  assert.ok(/RAM/.test(logic.cloneGuardrail(8, 4096, pc16, 16384)));
  assert.ok(/GB/.test(logic.cloneGuardrail(8, 4096, pc16, 16384)));
  assert.strictEqual(logic.cloneGuardrail(2, 2048, pc16, 16384), '');
});
t('progress label active/done/failed/cancelled', () => {
  assert.ok(logic.cloneProgressLabel({ active: true, total: 6, done: 1, failed: [], currentName: 'P Copy 2' })
    .startsWith('Clone হচ্ছে 2/6'));
  assert.ok(/6টা phone তৈরি/.test(logic.cloneProgressLabel({ active: false, total: 6, done: 6, failed: [] })));
  assert.ok(/1টা হয়নি: P Copy 3/.test(logic.cloneProgressLabel(
    { active: false, total: 6, done: 5, failed: ['P Copy 3'] })));
  assert.ok(/বাতিল/.test(logic.cloneProgressLabel(
    { active: false, total: 6, done: 2, failed: [], cancelled: true })));
});
t('non-blocking: only source phone locked during batch', () => {
  assert.deepStrictEqual(logic.cloneLockedIds({ active: true, sourceId: 'a' }), ['a']);
  assert.deepStrictEqual(logic.cloneLockedIds({ active: false, sourceId: 'a' }), []);
  assert.deepStrictEqual(logic.cloneLockedIds(null), []);
});
t('main: async copy, immediate return, cancel, failure continues', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  assert.ok(main.includes('fs.promises.cp'), 'async copy, no cpSync freeze');
  assert.ok(!main.includes('fs.cpSync'), 'no synchronous copy left');
  assert.ok(main.includes('runCloneBatch(inst, plans).catch'), 'batch fired, not awaited');
  assert.ok(main.includes("handle('msr:cloneBatch', startCloneBatch)"));
  assert.ok(main.includes("handle('msr:cloneCancel', cancelCloneBatch)"));
  assert.ok(main.includes('cloneBatch.failed.push(plan.name)'), 'failure recorded, loop continues');
  assert.ok(main.includes('if (cloneBatch.cancelled) break;'));
});
t('renderer: clone dialog picks, no busy on confirm, banner + cancel', () => {
  const r = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer', 'renderer.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer', 'index.html'), 'utf8');
  for (const c of ['2', '4', '6', '8']) assert.ok(html.includes('data-count="' + c + '"'), 'pick ' + c);
  assert.ok(html.includes('id="cloneCount"') && html.includes('id="cloneStatus"'));
  assert.ok(html.includes('id="cloneCancelBtn"'));
  assert.ok(r.includes('window.msr.cloneBatch(id, count)'));
  assert.ok(!/act\(\(\) => window\.msr\.clone/.test(r), 'clone must not set busy');
  assert.ok(r.includes('openClone(inst)'));
});
t('optimistic stop flips to stopped immediately', () => {
  assert.strictEqual(logic.optimisticStatus('running', 'stopped'), 'stopped');
  assert.strictEqual(logic.optimisticStatus('starting', 'stopped'), 'stopped');
});
t('optimistic start shows starting, then running', () => {
  assert.strictEqual(logic.optimisticStatus('stopped', 'starting'), 'starting');
  assert.strictEqual(logic.optimisticStatus('starting', 'starting'), 'starting');
  assert.strictEqual(logic.optimisticStatus('running', 'starting'), 'running');
  assert.strictEqual(logic.optimisticStatus('running', undefined), 'running');
});
t('prune optimistic when server agrees / phone gone', () => {
  const inst = [{ id: 'a', status: 'stopped' }, { id: 'b', status: 'running' }, { id: 'c', status: 'stopped' }];
  assert.deepStrictEqual(
    logic.pruneOptimistic({ a: 'stopped', b: 'starting', c: 'starting', d: 'stopped' }, inst),
    { c: 'starting' });
});
t('main: instant stop emu kill, 1.5s grace, taskkill tree, state first', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  const stop = main.slice(main.indexOf('async function stopInstance'), main.indexOf('// ---------- batch clone'));
  assert.ok(stop.indexOf('running.delete(id)') < stop.indexOf("'emu', 'kill'"), 'card flips before kill');
  assert.ok(stop.includes('pushState(); // UI flips NOW'));
  assert.ok(stop.includes('1500'), 'short grace');
  assert.ok(stop.includes("'taskkill.exe', ['/F', '/T', '/PID'"), 'force tree kill');
  assert.ok(stop.includes('opts.wait'), 'internal callers can wait');
  assert.ok(!stop.includes('2500'), 'old slow wait gone');
});
t('renderer: start/stop flip before IPC resolves, no busy', () => {
  const r = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer', 'renderer.js'), 'utf8');
  assert.ok(r.includes("optimistic[inst.id] = 'stopped'; render();"));
  assert.ok(r.includes("optimistic[inst.id] = 'starting'; render();"));
  assert.ok(!/act\(\(\) => window\.msr\.(start|stop)/.test(r), 'start/stop must not set busy');
});

console.log(n + ' clone-instant tests pass');
