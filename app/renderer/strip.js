'use strict';
const $ = (id) => document.getElementById(id);
const masterId = new URLSearchParams(location.search).get('id');
let state = null;
let expanded = false;

function setExpanded(v) {
  expanded = v;
  document.body.classList.toggle('expanded', v);
  window.msr.stripExpand(v);
  render();
}
$('controlBtn').addEventListener('click', () => setExpanded(!expanded));
$('closeBtn').addEventListener('click', () => setExpanded(false));
document.querySelectorAll('.key').forEach((b) => {
  b.addEventListener('click', () => window.msr.phoneKey(masterId, Number(b.dataset.key)));
});
document.querySelectorAll('.action').forEach((b) => {
  b.addEventListener('click', () => window.msr.phoneAction(masterId, b.dataset.action));
});
function selected() {
  return Array.from(document.querySelectorAll('#followers input:checked')).map((c) => c.value);
}
$('startBtn').addEventListener('click', async () => {
  const f = selected();
  if (!f.length) { $('status').textContent = 'অন্তত একটা phone tick দাও'; return; }
  const r = await window.msr.syncStart(masterId, f);
  if (r && r.state) state = r.state;
  if (r && !r.ok) $('status').textContent = r.error;
  render();
});
$('stopBtn').addEventListener('click', async () => {
  const r = await window.msr.syncStop();
  if (r && r.state) state = r.state;
  render();
});

function render() {
  if (!state) return;
  const master = state.instances.find((i) => i.id === masterId);
  if (master) {
    $('panelTitle').textContent = 'Control — ' + master.name;
    $('panelIntro').textContent = master.name + '-এ যেখানে click করবে, tick দেওয়া phone গুলোতেও ঠিক সেখানেই click হবে।';
  }
  const active = state.sync.active && state.sync.masterId === masterId;
  $('controlBtn').classList.toggle('on', !!state.sync.active);
  const st = $('status');
  st.textContent = state.sync.active
    ? 'Control চলছে — ' + state.sync.followerIds.length + 'টা phone connect'
    : 'Control বন্ধ';
  st.className = state.sync.active ? 'on' : '';
  st.id = 'status';
  $('startBtn').disabled = active;
  $('stopBtn').disabled = !state.sync.active;
  const prev = selected();
  const checked = prev.length ? prev : (state.sync.savedFollowerIds || []);
  const box = $('followers');
  box.innerHTML = '';
  const others = state.instances.filter((i) => i.status !== 'stopped' && i.id !== masterId);
  if (!others.length) {
    box.innerHTML = '<div class="empty">আরেকটা phone Start করলেই এখানে tick দেওয়ার option আসবে।</div>';
    return;
  }
  for (const inst of others) {
    const label = document.createElement('label');
    label.className = 'follower';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = inst.id;
    cb.checked = checked.includes(inst.id);
    cb.addEventListener('change', () => window.msr.syncSave(masterId, selected()));
    const name = document.createElement('span');
    name.textContent = inst.name;
    label.appendChild(cb); label.appendChild(name);
    box.appendChild(label);
  }
}
window.msr.onState((s) => { state = s; render(); });
window.msr.onStripScale((v) => {
  const scale = (v && typeof v === 'object') ? v.scale : v;
  document.documentElement.style.setProperty('--s', String(scale));
  if (v && v.barWidth) document.documentElement.style.setProperty('--barw', v.barWidth + 'px');
});
window.msr.getState().then((r) => { if (r && r.state) { state = r.state; render(); } });

$('pasteBtn').addEventListener('click', () => window.msr.paste(masterId));
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') window.msr.paste(masterId); });
