'use strict';
const $ = (id) => document.getElementById(id);
let state = null;
let editingId = null;
let deletingId = null;
let updatingId = null;
let selectedIds = new Set();
let searchText = '';
let menuOpenId = null;
let cloningId = null;
let busy = false;
// Optimistic Start/Stop: card flips the instant the button is clicked,
// before the backend confirms. Pruned when server state agrees.
let optimistic = {};
const ANDROID_VERSIONS = [{api:28,label:'Android 9'},{api:33,label:'Android 13'},{api:34,label:'Android 14'},{api:35,label:'Android 15'},{api:36,label:'Android 16'}];
const androidLabel = (api) => (ANDROID_VERSIONS.find(v => v.api === Number(api)) || {}).label || ('Android ' + api);

const ICONS = {
  phone: '<svg viewBox="0 0 24 24"><path d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm5 18.2a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></svg>',
  apk: '<svg viewBox="0 0 24 24"><path d="M12 3v10.6l3.6-3.6L17 11.4l-5 5-5-5 1.4-1.4L12 13.6V3h0zM5 19h14v2H5z"/></svg>',
  clone: '<svg viewBox="0 0 24 24"><path d="M8 8h12v12H8zM4 4h12v3H7v9H4z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.7 7.7 0 0 0-1.7-1L14.9 3h-4l-.4 2.6a7.7 7.7 0 0 0-1.7 1l-2.4-1-2 3.4L6.4 11a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.7 7.7 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.7 7.7 0 0 0 1.7-1l2.4 1 2-3.4zM12.9 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>',
  update: '<svg viewBox="0 0 24 24"><path d="M12 5V1L6 7l6 6V9a5 5 0 1 1-5 5H5a7 7 0 1 0 7-9z" transform="scale(-1,1) translate(-24,0)"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h1.6v-8zm3.4 0v8H15v-8z"/></svg>',
};

function toast(msg, isError) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), 5200);
}

function statusLabel(s) {
  return s === 'running' ? 'চলছে' : s === 'starting' ? 'চালু হচ্ছে…' : 'বন্ধ';
}

function fillAndroidSelect(sel, selectedApi) {
  // MSRPlay Lite: only Android 9 ships inside. Existing other-version
  // phones keep their version shown (never silently converted).
  sel.innerHTML = '';
  const selApi = Number(selectedApi || 28);
  const versions = selApi === 28 ? [{ api: 28, label: 'Android 9' }]
    : [{ api: selApi, label: androidLabel(selApi) }, { api: 28, label: 'Android 9' }];
  for (const v of versions) {
    const opt = document.createElement('option');
    opt.value = String(v.api);
    opt.textContent = v.label + (v.api === 28 ? ' (Lite-এ তৈরি আছে)' : ' (Lite-এ চলবে না)');
    sel.appendChild(opt);
  }
  sel.value = String(selApi);
}
function updateAndroidNote() {
  const api = Number($('fAndroid').value);
  const images = (state && state.engine && state.engine.images) || {};
  $('androidNote').classList.toggle('hidden', !!images[api]);
}

function render() {
  if (!state) return;
  const installed = state.engine.installed;
  const runningCount = state.instances.filter(i => i.status !== 'stopped').length;
  $('statusLine').textContent = !installed
    ? 'Engine পাওয়া যাচ্ছে না'
    : state.instances.length
      ? state.instances.length + 'টা phone' + (runningCount ? ' · ' + runningCount + 'টা চলছে' : '')
      : 'Android 9 Lite · তৈরি';
  $('fallbackCard').classList.toggle('hidden', installed);
  // Engine ready: no download UI may linger from an earlier incomplete run.
  if (installed && !state.setupInProgress) $('progressWrap').classList.add('hidden');
  if (!installed) {
    $('setupBtn').disabled = busy || state.setupInProgress;
    $('setupBtnText').textContent = state.setupInProgress ? 'Download চলছে…'
      : state.setupFailed ? 'আবার চেষ্টা করো' : 'Engine download করো';
    $('fallbackText').textContent = state.setupFailed
      ? 'Download মাঝপথে বন্ধ হয়ে গেছে। Internet ঠিক আছে কিনা দেখে আবার চেষ্টা করো — যা download হয়েছে তা আবার হবে না।'
      : 'Engine folder পাওয়া যাচ্ছে না। MSRPlay folder-টা পুরোটা একসাথে রাখো, শুধু exe আলাদা কোরো না।';
  }
  $('createBtn').disabled = !installed || busy;
  const acc = state.accel || {};
  const accelOff = !!state.accelNeeded || (acc.checked && !acc.usable);
  $('accelCard').classList.toggle('hidden', !accelOff);
  $('accelBtn').disabled = busy || state.accelFixInProgress;
  $('accelBtnText').textContent = state.accelFixInProgress ? 'ঠিক করা চলছে…' : 'Acceleration ঠিক করো';
  const accLabel = acc.label || 'Acceleration: check হচ্ছে…';
  const accCls = 'accel-status' + (acc.checked ? (acc.usable ? ' accel-on' : ' accel-off') : '');
  const ah = $('accelStatusHelp');
  if (ah) { ah.textContent = accLabel; ah.className = accCls; }
  const am = $('accelStatusMain');
  if (am) { am.textContent = accLabel; am.className = accCls; }
  const sh = $('stripStatusHelp');
  if (sh) {
    const sd = state.stripDiag || {};
    sh.textContent = sd.ok === false
      ? 'Phone side bar তৈরি হয়নি: ' + (sd.error || 'অজানা কারণ') + ' — Log file খুলে screenshot পাঠাও'
      : 'Phone side bar: ' + (sd.attached ? sd.attached + 'টা phone-এ লাগানো আছে' : 'phone Start করলেই পাশে আসবে');
    sh.className = 'accel-status' + (sd.ok === false ? ' accel-off' : (sd.attached ? ' accel-on' : ''));
  }
  const abh = $('accelBtnHelp');
  if (abh) abh.disabled = busy || state.accelFixInProgress;
  $('emptyState').classList.toggle('hidden', state.instances.length > 0);
  optimistic = pruneOptimistic(optimistic, state.instances);
  renderCloneStatus();
  $('dataPath').textContent = 'Data: ' + state.dataRoot;

  const list = $('phoneList');
  list.innerHTML = '';
  const cloneSourceId = state.cloneBatch && state.cloneBatch.active ? state.cloneBatch.sourceId : null;
  const visible = state.instances.filter((inst) => {
    if (!searchText) return true;
    const hay = (inst.name + ' ' + (inst.settings.brand || '') + ' ' + (inst.settings.model || '')).toLowerCase();
    return hay.includes(searchText);
  });
  for (const inst of visible) {
    const s = inst.settings || {};
    const effStatus = optimisticStatus(inst.status, optimistic[inst.id]);
    const runningNow = effStatus !== 'stopped';
    const cloneLocked = inst.id === cloneSourceId;
    const row = document.createElement('div');
    row.className = 'phone-row' + (runningNow ? ' is-running' : '');
    const brandLine = ((s.brand || '') + ' ' + (s.model || '')).trim();
    const simLine = s.phoneNumber ? ' · ' + formatSim(s.phoneNumber) : '';
    row.innerHTML =
      '<label class="row-check"><input type="checkbox" class="row-select"></label>' +
      '<div class="row-name"><div class="phone-name"></div><div class="phone-meta">RAM ' + (s.ram / 1024) + ' GB' + simLine + (cloneLocked ? ' · Clone হচ্ছে…' : '') + '</div></div>' +
      '<div class="row-brand"><span class="android">' + androidLabel(s.android) + '</span><div class="phone-meta">' + brandLine + '</div></div>' +
      '<div class="status status-' + effStatus + '">' + statusLabel(effStatus) + '</div>' +
      '<div class="row-actions"></div>' +
      '<div class="row-menu hidden"></div>';
    row.querySelector('.phone-name').textContent = inst.name;
    const check = row.querySelector('.row-select');
    check.checked = selectedIds.has(inst.id);
    check.addEventListener('change', () => {
      if (check.checked) selectedIds.add(inst.id); else selectedIds.delete(inst.id);
      syncSelectAll();
    });
    const mk = (parent, label, icon, cls, disabled, fn) => {
      const b = document.createElement('button');
      b.className = 'btn ' + cls;
      b.innerHTML = (icon || '') + '<span></span>';
      b.querySelector('span').textContent = label;
      b.disabled = !!disabled || busy;
      b.addEventListener('click', fn);
      parent.appendChild(b);
      return b;
    };
    const actions = row.querySelector('.row-actions');
    if (runningNow) mk(actions, 'Close', ICONS.stop, 'btn-stop btn-row-main', false, () => instantStop(inst));
    else mk(actions, 'Start', ICONS.play, 'btn-start btn-row-main', cloneLocked, () => {
      const pc = state.pcRamMB || 0;
      const runningRam = state.instances.filter(i => i.status !== 'stopped')
        .reduce((a, i) => a + i.settings.ram, 0) + inst.settings.ram;
      if (pc && runningRam > pc * 0.75 &&
          !confirm('সাবধান বন্ধু: চলমান phone গুলো মিলে computer-এর RAM-এর 75%-এর বেশি খাবে। Computer slow হতে পারে।\n\nতবুও Start করবে?')) return;
      instantStart(inst);
    });
    const gear = mk(actions, '', ICONS.gear, 'btn-ghost btn-icon', runningNow || cloneLocked, () => openForm(inst));
    gear.title = 'Setting';
    const dots = mk(actions, '...', '', 'btn-ghost btn-icon', false, () => {
      menuOpenId = menuOpenId === inst.id ? null : inst.id;
      render();
    });
    dots.title = 'আরো কাজ';
    const menu = row.querySelector('.row-menu');
    if (menuOpenId === inst.id) {
      menu.classList.remove('hidden');
      mk(menu, 'APK Install', ICONS.apk, 'btn-ghost btn-small', !runningNow, () => act(() => window.msr.installApk(inst.id)));
      mk(menu, 'Wallpaper বদলাও', ICONS.apk, 'btn-ghost btn-small', !runningNow, () => act(() => window.msr.setWallpaper(inst.id)));
      mk(menu, 'Clone', ICONS.clone, 'btn-ghost btn-small', runningNow || cloneLocked || (state.cloneBatch && state.cloneBatch.active), () => openClone(inst));
      mk(menu, 'Android Update', ICONS.update, 'btn-ghost btn-small', runningNow || cloneLocked, () => openUpdate(inst));
      mk(menu, 'Delete', ICONS.trash, 'btn-ghost btn-small', cloneLocked, () => {
        deletingId = inst.id;
        $('deleteText').textContent = '"' + inst.name + '" delete করলে এই phone-এর সব app, account আর data মুছে যাবে।';
        $('deleteModal').classList.remove('hidden');
      });
    }
    list.appendChild(row);
  }
  syncSelectAll();


}

// Generate/clone in background: NO global busy flag, so every other
// phone stays clickable and running phones are never disturbed.
function actBackground(fn, okToast) {
  toast('Phone তৈরি হচ্ছে background-এ — বাকি phone গুলো চালাতে পারো, ওগুলো যেমন আছে তেমনই থাকবে।');
  Promise.resolve().then(fn).then(res => {
    if (res && res.state) state = res.state;
    if (res && !res.ok) toast(res.error, true);
    else if (okToast) toast(okToast);
    render();
  }).catch(e => { toast(String(e && e.message || e), true); render(); });
}

async function act(fn) {
  if (busy) return;
  busy = true; render();
  try {
    const res = await fn();
    if (res && res.state) state = res.state;
    if (res && !res.ok) { toast(res.error, true); }
    return res;
  } catch (e) {
    toast(String(e && e.message || e), true);
   
  } finally {
    busy = false;
    if (!state || !state.setupInProgress) $('progressWrap').classList.add('hidden');
    render();
  }
}


// Mirrors lib/logic.js optimisticStatus/pruneOptimistic (renderer is sandboxed).
function optimisticStatus(serverStatus, override) {
  if (override === 'stopped') return 'stopped';
  if (override === 'starting') return serverStatus === 'running' ? 'running' : 'starting';
  return serverStatus;
}
function pruneOptimistic(overrides, instances) {
  const out = {};
  for (const [id, ov] of Object.entries(overrides || {})) {
    const inst = (instances || []).find(i => i.id === id);
    if (!inst) continue;
    if (ov === 'stopped' && inst.status === 'stopped') continue;
    if (ov === 'starting' && inst.status !== 'stopped') continue;
    out[id] = ov;
  }
  return out;
}
// Instant Start/Stop: flip the card NOW, backend catches up behind.
// No busy flag — other phones stay clickable.
function instantStart(inst) {
  optimistic[inst.id] = 'starting'; render();
  window.msr.start(inst.id).then(res => {
    if (res && res.state) state = res.state;
    if (res && !res.ok) { delete optimistic[inst.id]; toast(res.error, true); }
    render();
  }).catch(e => { delete optimistic[inst.id]; toast(String(e && e.message || e), true); render(); });
}
function instantStop(inst) {
  optimistic[inst.id] = 'stopped'; render();
  window.msr.stop(inst.id).then(res => {
    if (res && res.state) state = res.state;
    if (res && !res.ok) { delete optimistic[inst.id]; toast(res.error, true); }
    render();
  }).catch(e => { delete optimistic[inst.id]; toast(String(e && e.message || e), true); render(); });
}


function formatSim(n) {
  const s = String(n || '');
  if (s.startsWith('+880') && s.length === 14) return '+880 ' + s.slice(4, 8) + '-' + s.slice(8);
  return s;
}
function syncSelectAll() {
  const box = $('selectAll');
  if (!box || !state) return;
  const ids = state.instances.map(i => i.id);
  box.checked = ids.length > 0 && ids.every(id => selectedIds.has(id));
}
$('selectAll').addEventListener('change', () => {
  selectedIds = $('selectAll').checked && state ? new Set(state.instances.map(i => i.id)) : new Set();
  render();
});
$('searchBox').addEventListener('input', () => { searchText = $('searchBox').value.trim().toLowerCase(); render(); });
function selectedInstances() {
  return state ? state.instances.filter(i => selectedIds.has(i.id)) : [];
}
$('batchStart').addEventListener('click', () => {
  const targets = selectedInstances().filter(i => i.status === 'stopped');
  if (!targets.length) { toast('আগে বন্ধ phone গুলো tick দাও বন্ধু।', true); return; }
  targets.forEach((inst, idx) => setTimeout(() => instantStart(inst), idx * 700));
});
$('batchStop').addEventListener('click', () => {
  const targets = selectedInstances().filter(i => i.status !== 'stopped');
  if (!targets.length) { toast('আগে চলমান phone গুলো tick দাও বন্ধু।', true); return; }
  targets.forEach((inst) => instantStop(inst));
});
$('batchDelete').addEventListener('click', async () => {
  const targets = selectedInstances();
  if (!targets.length) { toast('আগে phone tick দাও বন্ধু।', true); return; }
  if (!confirm(targets.length + 'টা phone delete করবে? সব app, account আর data মুছে যাবে।')) return;
  for (const inst of targets) { await act(() => window.msr.remove(inst.id)); selectedIds.delete(inst.id); }
  render();
});

// ---------- batch clone ----------
function renderCloneStatus() {
  const b = state && state.cloneBatch;
  const box = $('cloneStatus');
  if (!b || (!b.active && !b.total)) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('cloneStatusText').textContent = b.label || '';
  const finished = (b.done || 0) + ((b.failed || []).length);
  $('cloneBar').style.width = (b.total ? Math.round((finished / b.total) * 100) : 0) + '%';
  $('cloneCancelBtn').classList.toggle('hidden', !b.active || !!b.cancelled);
}
$('cloneCancelBtn').addEventListener('click', () => {
  window.msr.cloneCancel().then(res => { if (res && res.state) { state = res.state; render(); } });
});
function cloneCountValue() {
  const n = Math.round(Number($('cloneCount').value));
  return Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : 1;
}
function updateCloneWarn() {
  const inst = state && state.instances.find(i => i.id === cloningId);
  const el = $('cloneWarn');
  document.querySelectorAll('.clone-pick').forEach(btn => {
    btn.classList.toggle('selected', Number(btn.dataset.count) === cloneCountValue());
  });
  if (!inst) { el.textContent = ''; return; }
  const count = cloneCountValue();
  const pc = state.pcRamMB || 0;
  const notes = [];
  if (pc && count * inst.settings.ram > pc * 0.75) {
    notes.push(count + 'টা একসাথে চালালে RAM-এ ধরবে না — প্রায় ' +
      Math.max(1, Math.floor((pc * 0.75) / inst.settings.ram)) + 'টা করে চালিও। Clone করা যাবে।');
  }
  if (count >= 4) notes.push('Disk-এ প্রায় ' + Math.round((count * inst.settings.storage) / 1024) + ' GB পর্যন্ত লাগতে পারে।');
  el.textContent = notes.join(' ');
}
function openClone(inst) {
  cloningId = inst.id;
  $('cloneTitle').textContent = 'Clone — ' + inst.name;
  $('cloneCount').value = '4';
  updateCloneWarn();
  $('cloneModal').classList.remove('hidden');
}
document.querySelectorAll('.clone-pick').forEach(btn => {
  btn.addEventListener('click', () => { $('cloneCount').value = btn.dataset.count; updateCloneWarn(); });
});
$('cloneCount').addEventListener('input', updateCloneWarn);
$('cloneCancel').addEventListener('click', () => $('cloneModal').classList.add('hidden'));
$('cloneConfirm').addEventListener('click', () => {
  if (!cloningId) return;
  const id = cloningId;
  const count = cloneCountValue();
  $('cloneModal').classList.add('hidden');
  // No busy/act: cloning runs in background, dashboard stays usable.
  toast(count + 'টা clone background-এ তৈরি হচ্ছে — বাকি phone চালাতে পারো।');
  window.msr.cloneBatch(id, count).then(res => {
    if (res && res.state) state = res.state;
    if (res && !res.ok) { toast(res.error, true); }
    render();
  }).catch(e => toast(String(e && e.message || e), true));
});

// ---------- create / edit form ----------
const FALLBACK_BRANDS = [{id:'pixel_7',brand:'Google',model:'Pixel 7',width:1080,height:2400,dpi:420,ram:8192}];
function brandList() { return (state && state.brandProfiles && state.brandProfiles.length) ? state.brandProfiles : FALLBACK_BRANDS; }
function fillBrandSelect(selected) {
  const sel = $('fDevice'); sel.innerHTML = '';
  const groups = {};
  for (const b of brandList()) { (groups[b.brand] = groups[b.brand] || []).push(b); }
  for (const brand of Object.keys(groups)) {
    const g = document.createElement('optgroup'); g.label = brand;
    for (const b of groups[brand]) {
      const o = document.createElement('option');
      o.value = b.id; o.textContent = b.brand + ' ' + b.model;
      g.appendChild(o);
    }
    sel.appendChild(g);
  }
  sel.value = selected || 'pixel_7';
  if (!sel.value) sel.value = 'pixel_7';
}
function currentWindowSize() {
  const r = document.querySelector('input[name="windowChoice"]:checked');
  return r ? r.value : 'medium';
}
function setWindowSize(id) {
  const wanted = ['small', 'medium', 'large'].includes(id) ? id : 'medium';
  document.querySelectorAll('input[name="windowChoice"]').forEach((r) => { r.checked = r.value === wanted; });
}
function currentPreset() {
  const r = document.querySelector('input[name="presetChoice"]:checked');
  return r ? r.value : 'custom';
}
function setPreset(id) {
  document.querySelectorAll('input[name="presetChoice"]').forEach((r) => { r.checked = r.value === id; });
  const pr = ((state && state.perfPresets) || []).find((x) => x.id === id);
  if (pr) {
    $('fCpu').value = String(pr.cpu);
    $('fRes').value = pr.resolution;
    $('fWidth').value = pr.width; $('fHeight').value = pr.height;
    $('fDpi').value = String(pr.dpi);
    $('customResRow').classList.add('hidden');
    if (pr.storage) $('fStorage').value = String(pr.storage);
    setRamChoice(pr.ram);
    if (pr.android) { $('fAndroid').value = String(pr.android); updateAndroidNote(); }
  }
  updateMultiNote();
}
function updateMultiNote() {
  const pc = state && state.pcRamMB ? state.pcRamMB : 0;
  const el = $('multiNote'); if (!el) return;
  if (!pc) { el.textContent = ''; return; }
  const est = (ram) => Math.max(0, Math.floor((pc - 4096) / ram));
  el.textContent = 'তোমার RAM ' + Math.round(pc / 1024) + ' GB: ৬ ফোন হালকা Mode-এ প্রায় ' + est(1536) +
    'টা, হালকা mode-এ প্রায় ' + est(2048) + 'টা, সাধারণ mode-এ প্রায় ' + est(4096) +
    'টা phone একসাথে চলতে পারে।';
}
document.querySelectorAll('input[name="presetChoice"]').forEach((r) => {
  r.addEventListener('change', () => { if (r.checked) setPreset(r.value); });
});
function setRamChoice(ram) {
  let matched = [1536, 2048, 4096, 8192].includes(Number(ram));
  $('fRam').value = String(ram);
  const note = $('ramCustomNote');
  if (!matched) {
    note.textContent = 'এখন RAM ' + (ram / 1024) + ' GB — বদলাতে উপরের option বাছো, বা আরো Setting-এ যাও।';
    note.classList.remove('hidden');
  } else note.classList.add('hidden');
  updateFormWarn();
}
$('fDevice').addEventListener('change', () => {
  const b = brandList().find((x) => x.id === $('fDevice').value);
  if (!b) return;
  $('fRes').value = 'custom';
  $('fWidth').value = b.width; $('fHeight').value = b.height;
  $('fDpi').value = String(b.dpi);
  $('customResRow').classList.remove('hidden');
});
$('fRam').addEventListener('change', () => setRamChoice(Number($('fRam').value)));
$('fRes').addEventListener('change', () => $('customResRow').classList.toggle('hidden', $('fRes').value !== 'custom'));
$('fAndroid').addEventListener('change', updateAndroidNote);

function updateFormWarn() {
  const ram = Number($('fRam').value);
  const pc = state && state.pcRamMB ? state.pcRamMB : 0;
  let msg = '';
  if (pc && ram > pc) msg = 'সাবধান: এই RAM computer-এর মোট RAM-এর চেয়েও বেশি! RAM কমাও।';
  else if (pc && ram > pc * 0.6) msg = 'সাবধান: এই phone computer-এর RAM-এর বড় অংশ খাবে, অন্য কাজ slow হতে পারে।';
  $('formWarn').textContent = msg;
}

function openForm(inst) {
  editingId = inst ? inst.id : null;
  $('formTitle').textContent = inst ? 'Setting — ' + inst.name : 'নতুন Phone';
  $('formSubmit').textContent = inst ? 'Save করো' : 'Phone তৈরি করো';
  $('fName').value = inst ? inst.name : 'MSR Phone ' + ((state ? state.instances.length : 0) + 1);
  const s = inst ? inst.settings : {};
  fillAndroidSelect($('fAndroid'), s.android || 28);
  updateAndroidNote();
  fillBrandSelect(s.device || 'pixel_7');
  $('fPhone').value = s.phoneNumber || '';
  $('fData').checked = !!s.mobileData;
  setWindowSize(s.windowSize || 'medium');
  $('fCpu').value = String(s.cpu || 4);
  $('fRes').value = s.resolution || '1080x1920';
  $('fWidth').value = s.width || 1080;
  $('fHeight').value = s.height || 1920;
  $('customResRow').classList.toggle('hidden', $('fRes').value !== 'custom');
  $('fDpi').value = String(s.dpi || 420);
  $('fStorage').value = String(s.storage || 4096);
  $('advancedBox').open = false;
  const pcGB = state && state.pcRamMB ? Math.round(state.pcRamMB / 1024) : null;
  $('pcInfo').textContent = pcGB ? 'তোমার computer-এর RAM: ' + pcGB + ' GB' : '';
  setRamChoice(s.ram || 4096);
  const presetId = s.preset && s.preset !== 'custom' ? s.preset
    : (!inst ? 'six' : ((s.ram || 4096) <= 2048 ? 'light' : (s.ram || 4096) >= 8192 ? 'power' : 'normal'));
  document.querySelectorAll('input[name="presetChoice"]').forEach((r) => { r.checked = r.value === presetId; });
  if (!inst) setPreset('six'); // Lite default: 1.5 GB / 1 core / 720p / 4 GB, 6 phones
  updateMultiNote();
  $('formModal').classList.remove('hidden');
  $('fName').focus(); $('fName').select();
}
$('createBtn').addEventListener('click', () => openForm(null));
$('formCancel').addEventListener('click', () => $('formModal').classList.add('hidden'));
$('formSubmit').addEventListener('click', () => {
  const input = {
    name: $('fName').value,
    android: Number($('fAndroid').value), device: $('fDevice').value,
    ram: Number($('fRam').value), cpu: Number($('fCpu').value),
    resolution: $('fRes').value, width: Number($('fWidth').value), height: Number($('fHeight').value),
    dpi: Number($('fDpi').value), storage: Number($('fStorage').value),
    preset: currentPreset(), phoneNumber: $('fPhone').value, mobileData: $('fData').checked, windowSize: currentWindowSize(),
    // v3.4: new phone = Brand mode; editing keeps the phone's existing mode.
    brandMode: editingId ? ((state.instances.find(i => i.id === editingId) || {}).settings || {}).brandMode || 'play' : 'play',
  };
  const pc = state && state.pcRamMB ? state.pcRamMB : 0;
  if (pc && input.ram > pc &&
      !confirm('এই phone-এর RAM computer-এর মোট RAM-এর চেয়েও বেশি — phone চলবে না বললেই চলে।\n\nতবুও এভাবেই রাখবে?')) return;
  $('formModal').classList.add('hidden');
  if (editingId) {
    const inst = state.instances.find(i => i.id === editingId);
    const androidChanged = inst && Number(inst.settings.android) !== input.android;
    actBackground(async () => {
      const res = await window.msr.update(editingId, input);
      if (res.ok && androidChanged) {
        setTimeout(() => { openUpdate(inst); $('uAndroid').value = String(input.android); }, 50);
      }
      return res;
    });
  } else {
    actBackground(async () => window.msr.create(input), 'Phone তৈরি! এখন Start চাপো।');
  }
});

// ---------- Android update / delete ----------
function openUpdate(inst) {
  updatingId = inst.id;
  $('updateTitle').textContent = 'Android Update — ' + inst.name;
  fillAndroidSelect($('uAndroid'), 28);
  $('updateModal').classList.remove('hidden');
}
$('updateCancel').addEventListener('click', () => $('updateModal').classList.add('hidden'));
$('updateCopy').addEventListener('click', () => {
  $('updateModal').classList.add('hidden');
  if (updatingId) actBackground(() => window.msr.updateAndroid(updatingId, Number($('uAndroid').value), 'copy'));
});
$('updateReset').addEventListener('click', () => {
  const api = Number($('uAndroid').value);
  if (!confirm('শেষবার জিজ্ঞেস করছি বন্ধু: এই phone-এর সব data, app আর account reset হয়ে যাবে।\n\nসত্যিই ' + androidLabel(api) + '-এ update করবে?')) return;
  $('updateModal').classList.add('hidden');
  if (updatingId) act(() => window.msr.updateAndroid(updatingId, api, 'reset'));
});
$('deleteCancel').addEventListener('click', () => $('deleteModal').classList.add('hidden'));
$('deleteConfirm').addEventListener('click', () => {
  $('deleteModal').classList.add('hidden');
  if (deletingId) act(() => window.msr.remove(deletingId));
});

// ---------- help / fallback setup ----------
async function runAccelFix() {
  if (busy) return; busy = true; render();
  try {
    const r = await window.msr.fixAccel();
    if (r.state) state = r.state;
    if (!r.ok) toast(r.error, true); else toast('Acceleration ঠিক আছে — এখন phone Start করো');
  } catch (e) { toast(String(e.message || e), true); }
  busy = false; render();
}
$('accelBtn').addEventListener('click', runAccelFix);
$('accelBtnHelp').addEventListener('click', () => { $('helpModal').classList.add('hidden'); runAccelFix(); });
$('helpBtn').addEventListener('click', () => $('helpModal').classList.remove('hidden'));
$('helpClose').addEventListener('click', () => $('helpModal').classList.add('hidden'));
$('openDataBtn').addEventListener('click', () => window.msr.openData());
$('openLogBtn').addEventListener('click', () => window.msr.openLog());
$('syncTestBtn').addEventListener('click', async () => {
  const r = await window.msr.syncTest();
  if (r && r.state) state = r.state;
  toast(r && r.ok ? 'Sync Test tap পাঠানো হয়েছে — follower phone-এর screen দেখো' : (r && r.error), !(r && r.ok));
  render();
});
$('setupBtn').addEventListener('click', () => {
  if (state && state.engine && state.engine.installed) return; // already ready
  $('progressWrap').classList.remove('hidden');
  $('progressLabel').textContent = 'Download হচ্ছে… অপেক্ষা করো, বন্ধ কোরো না';
  $('progressBar').style.width = '2%';
  act(async () => {
    const res = await window.msr.setup();
    if (res.ok) toast('তৈরি! এখন নতুন Phone বানাও।');
    return res;
  });
});

$('arrangeBtn').addEventListener('click', () => act(() => window.msr.arrange()));
$('arrangeBtn2').addEventListener('click', () => act(() => window.msr.arrange()));

// ---------- events from main ----------
// v3: no dashboard Log — internal log file only (সাহায্য থেকে খোলা যায়)
window.msr.onProgress(d => {
  $('progressWrap').classList.remove('hidden');
  $('progressLabel').textContent = d.label + (d.percent != null ? ' — ' + d.percent + '%' : '…');
  if (d.percent != null) $('progressBar').style.width = d.percent + '%';
});
window.msr.onState(s => { state = s; render(); });
window.msr.getState().then(res => {
  if (res && res.state) { state = res.state; render(); }
});
