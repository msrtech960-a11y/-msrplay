'use strict';
// Pure logic for MSRPlay — no Electron / fs imports, unit-testable in Node.

const ANDROID_VERSIONS = [
  { api: 28, label: 'Android 9' },
  { api: 33, label: 'Android 13' },
  { api: 34, label: 'Android 14' },
  { api: 35, label: 'Android 15' },
  { api: 36, label: 'Android 16' },
];
const DEFAULT_API = 36;
const RAM_OPTIONS = [1024, 1536, 2048, 3072, 4096, 6144, 8192, 12288, 16384];
const CPU_OPTIONS = [1, 2, 4, 6, 8];
const RESOLUTIONS = [
  { id: '720x1280', width: 720, height: 1280, label: '720 × 1280 (HD)' },
  { id: '1080x1920', width: 1080, height: 1920, label: '1080 × 1920 (Full HD)' },
  { id: '1080x2400', width: 1080, height: 2400, label: '1080 × 2400 (লম্বা screen)' },
  { id: '1440x3120', width: 1440, height: 3120, label: '1440 × 3120 (QHD+)' },
];
const STORAGE_OPTIONS = [4096, 8192, 16384]; // MB — 32/64 GB removed v4.7
const DEFAULT_STORAGE_MB = 4096; // হালকা default: 6 phones must fit disk
const NORMAL_STORAGE_MB = 8192; // normal/power default max
const DPI_OPTIONS = [240, 320, 420, 480, 560];
// Brand identity profiles: model/manufacturer name + screen + default RAM.
// NOTE: NOT the brand's real OS/software (no ColorOS/One UI/HyperOS) — the
// phone still runs Google Android. On google_apis_playstore images the
// ro.product.* build props are locked by init, so About's model line may
// still show the Google image name; we set AVD hw.device.* + the Android
// device_name (shown at top of About) to the chosen model.
const BRAND_PROFILES = [
  { id: 'pixel_9', brand: 'Google', model: 'Pixel 9', manufacturer: 'Google', width: 1080, height: 2424, dpi: 420, ram: 8192 },
  { id: 'samsung_s25', brand: 'Samsung', model: 'Galaxy S25', manufacturer: 'Samsung', width: 1080, height: 2340, dpi: 420, ram: 8192 },
  { id: 'samsung_a56', brand: 'Samsung', model: 'Galaxy A56', manufacturer: 'Samsung', width: 1080, height: 2340, dpi: 420, ram: 8192 },
  { id: 'oppo_reno13', brand: 'Oppo', model: 'Reno13', manufacturer: 'OPPO', width: 1080, height: 2424, dpi: 420, ram: 8192 },
  { id: 'oneplus_13', brand: 'OnePlus', model: 'OnePlus 13', manufacturer: 'OnePlus', width: 1440, height: 3168, dpi: 560, ram: 8192 },
  { id: 'vivo_v40', brand: 'Vivo', model: 'V40', manufacturer: 'vivo', width: 1080, height: 2392, dpi: 420, ram: 8192 },
  { id: 'xiaomi_15', brand: 'Xiaomi', model: 'Xiaomi 15', manufacturer: 'Xiaomi', width: 1200, height: 2670, dpi: 460, ram: 8192 },
  { id: 'redmi_note14', brand: 'Xiaomi', model: 'Redmi Note 14', manufacturer: 'Xiaomi', width: 1080, height: 2400, dpi: 420, ram: 4096 },
  { id: 'realme_14', brand: 'Realme', model: 'Realme 14', manufacturer: 'realme', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'infinix_hot50', brand: 'Infinix', model: 'Hot 50', manufacturer: 'Infinix', width: 1080, height: 2460, dpi: 420, ram: 4096 },
  { id: 'tecno_spark30', brand: 'Tecno', model: 'Spark 30', manufacturer: 'TECNO', width: 1080, height: 2460, dpi: 420, ram: 4096 },
  { id: 'honor_400', brand: 'Honor', model: 'Honor 400', manufacturer: 'HONOR', width: 1080, height: 2412, dpi: 420, ram: 8192 },
  { id: 'nothing_3a', brand: 'Nothing', model: 'Phone (3a)', manufacturer: 'Nothing', width: 1080, height: 2392, dpi: 420, ram: 8192 },
  { id: 'pixel_8', brand: 'Google', model: 'Pixel 8', manufacturer: 'Google', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'pixel_7', brand: 'Google', model: 'Pixel 7', manufacturer: 'Google', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'pixel_6', brand: 'Google', model: 'Pixel 6', manufacturer: 'Google', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'samsung_s24', brand: 'Samsung', model: 'Galaxy S24', manufacturer: 'Samsung', width: 1080, height: 2340, dpi: 420, ram: 8192 },
  { id: 'samsung_a55', brand: 'Samsung', model: 'Galaxy A55', manufacturer: 'Samsung', width: 1080, height: 2340, dpi: 420, ram: 8192 },
  { id: 'samsung_a15', brand: 'Samsung', model: 'Galaxy A15', manufacturer: 'Samsung', width: 1080, height: 2340, dpi: 420, ram: 4096 },
  { id: 'oppo_reno12', brand: 'Oppo', model: 'Reno12', manufacturer: 'OPPO', width: 1080, height: 2412, dpi: 420, ram: 8192 },
  { id: 'oppo_a3', brand: 'Oppo', model: 'A3', manufacturer: 'OPPO', width: 720, height: 1604, dpi: 320, ram: 4096 },
  { id: 'oneplus_12', brand: 'OnePlus', model: 'OnePlus 12', manufacturer: 'OnePlus', width: 1440, height: 3168, dpi: 560, ram: 8192 },
  { id: 'oneplus_nord4', brand: 'OnePlus', model: 'Nord 4', manufacturer: 'OnePlus', width: 1080, height: 2412, dpi: 420, ram: 8192 },
  { id: 'vivo_v30', brand: 'Vivo', model: 'V30', manufacturer: 'vivo', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'vivo_y28', brand: 'Vivo', model: 'Y28', manufacturer: 'vivo', width: 720, height: 1612, dpi: 320, ram: 4096 },
  { id: 'xiaomi_14', brand: 'Xiaomi', model: 'Xiaomi 14', manufacturer: 'Xiaomi', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'redmi_note13', brand: 'Xiaomi', model: 'Redmi Note 13', manufacturer: 'Xiaomi', width: 1080, height: 2400, dpi: 420, ram: 4096 },
  { id: 'realme_12', brand: 'Realme', model: 'Realme 12', manufacturer: 'realme', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'realme_c65', brand: 'Realme', model: 'Realme C65', manufacturer: 'realme', width: 720, height: 1604, dpi: 320, ram: 4096 },
  { id: 'infinix_hot40', brand: 'Infinix', model: 'Hot 40', manufacturer: 'Infinix', width: 1080, height: 2460, dpi: 420, ram: 4096 },
  { id: 'tecno_spark20', brand: 'Tecno', model: 'Spark 20', manufacturer: 'TECNO', width: 720, height: 1612, dpi: 320, ram: 4096 },
  { id: 'motorola_edge50', brand: 'Motorola', model: 'Edge 50', manufacturer: 'motorola', width: 1080, height: 2400, dpi: 420, ram: 8192 },
  { id: 'honor_200', brand: 'Honor', model: 'Honor 200', manufacturer: 'HONOR', width: 1080, height: 2664, dpi: 420, ram: 8192 },
  { id: 'nothing_2a', brand: 'Nothing', model: 'Phone (2a)', manufacturer: 'Nothing', width: 1080, height: 2412, dpi: 420, ram: 8192 },
];
const DEVICE_PROFILES = BRAND_PROFILES.map((b) => ({ id: b.id, label: b.brand + ' ' + b.model }));
function brandProfile(id) {
  return BRAND_PROFILES.find((b) => b.id === id) || BRAND_PROFILES.find((b) => b.id === 'pixel_7');
}
// Performance presets. Android 16 is heavier than LDPlayer's old Android 9,
// so multi-phone use needs the light preset; never promise LDPlayer counts.
const PERF_PRESETS = [
  // user: LDPlayer runs 6 on his 16 GB PC, MSRPlay must too.
  // 6 x 1.5 GB = 9 GB + ~4 GB Windows/MSRPlay = fits 16 GB.
  // Android 13 brand image is bundled in v4 (no download), animations
  // off on boot, Quick Boot snapshot on.
  { id: 'six', label: '৬ ফোন হালকা Mode', ram: 1536, cpu: 1, resolution: '720x1280', width: 720, height: 1280, dpi: 240, android: 33, storage: 4096 },
  { id: 'light', label: 'হালকা', ram: 2048, cpu: 2, resolution: '720x1280', width: 720, height: 1280, dpi: 320, storage: 4096 },
  { id: 'normal', label: 'সাধারণ', ram: 4096, cpu: 4, resolution: '1080x1920', width: 1080, height: 1920, dpi: 420, storage: 8192 },
  { id: 'power', label: 'শক্তিশালী', ram: 8192, cpu: 6, resolution: '1080x2400', width: 1080, height: 2400, dpi: 420, storage: 8192 },
];
function perfPreset(id) { return PERF_PRESETS.find((x) => x.id === id) || null; }
function applyPreset(settings, presetId) {
  const pr = perfPreset(presetId);
  if (!pr) return Object.assign({}, settings);
  const out = Object.assign({}, settings, {
    preset: pr.id, ram: pr.ram, cpu: pr.cpu,
    resolution: pr.resolution, width: pr.width, height: pr.height, dpi: pr.dpi,
    storage: pr.storage || DEFAULT_STORAGE_MB,
  });
  if (pr.android) out.android = pr.android;
  return out;
}
// Rough multi-phone estimate: reserve ~4 GB for Windows + MSRPlay itself.
function multiPhoneEstimate(pcRamMB, phoneRamMB) {
  const pc = Number(pcRamMB) || 0; const ph = Number(phoneRamMB) || 0;
  if (!pc || !ph) return 0;
  return Math.max(0, Math.floor((pc - 4096) / ph));
}
// Window size presets: target on-screen window HEIGHT in px. The emulator
// -scale flag (still present in the bundled emulator, marked deprecated)
// scales the whole window proportionally; we also write window.scale into
// emulator-user.ini right before each Start because the emulator rewrites
// that file on close. Dragging the window edge by hand can break the aspect
// ratio (long/thin) — choosing a size here keeps it proportional.
// NOTE: the side extended-controls toolbar is fixed-size in Google's
// emulator UI; there is no supported flag to shrink or hide only it.
const WINDOW_SIZES = [
  { id: 'small', label: 'ছোট', targetHeight: 560 },
  { id: 'medium', label: 'মাঝারি', targetHeight: 760 },
  { id: 'large', label: 'বড়', targetHeight: 980 },
];
const DEFAULT_WINDOW_SIZE = 'medium';
function windowSizePreset(id) {
  return WINDOW_SIZES.find((w) => w.id === id) || WINDOW_SIZES.find((w) => w.id === DEFAULT_WINDOW_SIZE);
}
// Scale factor so the phone window opens at the preset height, whatever
// the phone resolution is. Clamped to the emulator's accepted range.
function windowScale(settings) {
  const s = settings || {};
  const preset = windowSizePreset(s.windowSize);
  const height = Number(s.height) > 0 ? Number(s.height) : 2400;
  const scale = preset.targetHeight / height;
  return Math.round(Math.min(1, Math.max(0.12, scale)) * 1000) / 1000;
}
// emulator-user.ini content with window.scale set, other keys preserved
// (window.x/window.y/uuid the emulator saved last time stay untouched).
function emulatorUserIni(existingText, scale) {
  const lines = String(existingText || '').split(/\r?\n/).filter((l) => l.trim() !== '');
  let found = false;
  const out = lines.map((line) => {
    if (/^\s*window\.scale\s*=/.test(line)) { found = true; return 'window.scale = ' + scale; }
    return line;
  });
  if (!found) out.push('window.scale = ' + scale);
  if (!out.some((l) => /^\s*window\.x\s*=/.test(l))) out.push('window.x = 80');
  if (!out.some((l) => /^\s*window\.y\s*=/.test(l))) out.push('window.y = 40');
  return out.join('\n') + '\n';
}
// Pure dashboard Sync panel state: who can be master, who can be ticked
// as follower, and whether Start Sync is allowed right now.
function syncPanelState(instances, sync, selectedMasterId, selectedFollowerIds) {
  const runningPhones = (instances || []).filter((i) => i.status && i.status !== 'stopped');
  const masterId = runningPhones.some((i) => i.id === selectedMasterId)
    ? selectedMasterId : (runningPhones[0] ? runningPhones[0].id : null);
  const followerCandidates = runningPhones.filter((i) => i.id !== masterId);
  const followerIds = (selectedFollowerIds || []).filter((id) => followerCandidates.some((i) => i.id === id));
  return {
    runningIds: runningPhones.map((i) => i.id),
    masterId,
    followerCandidateIds: followerCandidates.map((i) => i.id),
    followerIds,
    canStart: !!(sync && !sync.active) && !!masterId && followerIds.length > 0,
    canStop: !!(sync && sync.active),
    needMorePhones: runningPhones.length < 2 && !(sync && sync.active),
  };
}
function sanitizePhoneNumber(v) {
  let s = String(v == null ? '' : v).replace(/[^0-9+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  let digits = s.replace(/\D/g, '');
  // Bangladesh local format 01XXXXXXXXX -> +8801XXXXXXXXX (clean About number)
  if (!s.startsWith('+') && /^01\d{9}$/.test(digits)) { digits = '880' + digits.slice(1); s = '+' + digits; }
  if (digits.length < 7 || digits.length > 15) return '';
  return (s.startsWith('+') ? '+' : '') + digits;
}
// Emulator -phone-number accepts DECIMAL DIGITS ONLY: "+880 1712-345678"
// makes it exit code 2 ("Phone number should be all decimal digits") and
// the phone never opens (William v4 log 2026-12-26). Stored/display form
// keeps +880 pretty format for UI/About; launch arg is digits only.
function emulatorPhoneNumber(v) {
  const n = sanitizePhoneNumber(v);
  return n ? n.replace(/\D/g, '') : '';
}
function formatPhoneNumber(v) {
  const n = sanitizePhoneNumber(v);
  if (!n) return '';
  if (n.startsWith('+880') && n.length === 14) return '+880 ' + n.slice(4, 8) + '-' + n.slice(8);
  return n;
}
// adb shell argument for Android device_name: MUST be quoted, otherwise
// "Oppo Reno12" arrives as just "Oppo" and brand name never saves fully.
function deviceNameArg(profile) {
  const p = profile || brandProfile('pixel_7');
  return "'" + (p.brand + ' ' + p.model).replace(/'/g, '') + "'";
}
// Repair old instances.json entries: derive brand/model/manufacturer from
// device id when missing/stale so brand choice always persists + displays.
function normalizeInstance(inst, opts) {
  const i = Object.assign({}, inst);
  i.settings = validateSettings(i.settings || {});
  // v4.7: phones that never booted (no userdata.img yet) with oversized
  // storage shrink to 4 GB — 16 GB config needed ~19.2 GB free and
  // FATAL'd on William's PC (17 GB free). Booted phones untouched.
  if (opts && opts.userdataExists === false && i.settings.storage > DEFAULT_STORAGE_MB) {
    i.settings = Object.assign({}, i.settings, { storage: DEFAULT_STORAGE_MB });
    i.storageShrunk = true;
  }
  return i;
}
// Disk needed to first-create userdata: emulator asks ~storage x 1.2
// (16 GB config -> need 19660 MB in William's log). Booted phones only
// need a little headroom for snapshot/cache writes.
function diskNeedMB(storageMB, userdataExists) {
  if (userdataExists) return 512;
  const s = STORAGE_OPTIONS.includes(Number(storageMB)) ? Number(storageMB) : DEFAULT_STORAGE_MB;
  return Math.ceil(s * 1.2);
}
function diskPreflight(opts) {
  const o = opts || {};
  const freeMB = Math.floor(Number(o.freeMB) || 0);
  const needMB = diskNeedMB(o.storageMB, !!o.userdataExists);
  const gb = (mb) => (Math.round((mb / 1024) * 10) / 10) + ' GB';
  const ok = freeMB >= needMB;
  return {
    ok, needMB, freeMB,
    message: ok ? '' :
      'জায়গা কম বন্ধু — এই ফোন চালু করতে প্রায় ' + gb(needMB) +
      ' খালি জায়গা লাগবে, কিন্তু computer-এ খালি আছে মাত্র ' + gb(freeMB) +
      '। কিছু file মুছে জায়গা খালি করো, বা ফোনের Storage 4 GB করে দাও।',
  };
}

function systemImagePackage(api, mode) {
  return 'system-images;android-' + api + ';' + imageTag(mode) + ';x86_64';
}
function androidLabel(api) {
  const v = ANDROID_VERSIONS.find((a) => a.api === Number(api));
  return v ? v.label : 'Android ' + api;
}

function sanitizeDisplayName(name) {
  return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 40);
}

// AVD ids may only contain [a-zA-Z0-9._-]
function avdIdFromName(name, existingIds) {
  const existing = new Set((existingIds || []).map((s) => String(s).toLowerCase()));
  let base = String(name == null ? '' : name)
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  if (!base) base = 'MSR-Phone';
  if (!/^[a-zA-Z]/.test(base)) base = 'MSR-' + base;
  base = base.slice(0, 48);
  let id = base;
  let n = 2;
  while (existing.has(id.toLowerCase())) { id = base + '-' + n; n += 1; }
  return id;
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function validateSettings(input) {
  const s = input || {};
  const ram = RAM_OPTIONS.includes(Number(s.ram)) ? Number(s.ram) : 4096;
  const cpu = CPU_OPTIONS.includes(Number(s.cpu)) ? Number(s.cpu) : 4;
  const presetForStorage = perfPreset(s.preset);
  const storage = STORAGE_OPTIONS.includes(Number(s.storage)) ? Number(s.storage)
    : (presetForStorage && presetForStorage.storage ? presetForStorage.storage : NORMAL_STORAGE_MB);
  const dpi = DPI_OPTIONS.includes(Number(s.dpi)) ? Number(s.dpi) : 420;
  const android = ANDROID_VERSIONS.some((a) => a.api === Number(s.android)) ? Number(s.android) : DEFAULT_API;
  const device = BRAND_PROFILES.some((d) => d.id === s.device) ? s.device : 'pixel_7';
  const profile = brandProfile(device);
  const preset = perfPreset(s.preset) ? s.preset : 'custom';
  const phoneNumber = sanitizePhoneNumber(s.phoneNumber);
  const windowSize = windowSizePreset(s.windowSize).id;
  // v3.4: no Play Store option anymore — new phones are Brand mode.
  // Existing phones keep their saved mode (never force-convert/delete data).
  const brandModeId = (s.brandMode === 'play' || s.brandMode === 'brand') ? s.brandMode : 'play';
  let resolution, width, height;
  if (!s.resolution && !s.width && !s.height) {
    resolution = 'custom'; width = profile.width; height = profile.height;
  } else if (s.resolution === 'custom') {
    resolution = 'custom';
    width = clampInt(s.width, 480, 2160, 1080);
    height = clampInt(s.height, 800, 3840, 1920);
  } else {
    const res = RESOLUTIONS.find((r) => r.id === s.resolution) ||
      RESOLUTIONS.find((r) => r.width === Number(s.width) && r.height === Number(s.height)) ||
      RESOLUTIONS[1];
    resolution = res.id; width = res.width; height = res.height;
  }
  return { ram, cpu, resolution, width, height, dpi, density: dpi, storage, android, device, brand: profile.brand, model: profile.model, manufacturer: profile.manufacturer, preset, phoneNumber, windowSize, brandMode: brandModeId, mobileData: !!s.mobileData };
}

// Optimized emulator launch flags. Quick Boot snapshot save/load stays ON
// (no -no-snapshot-save) so repeat starts are fast; -gpu host uses the PC
// graphics card; -accel on forces WHPX; boot animation off saves seconds.
// Quick Boot snapshot restores the OLD modem state, so a changed
// -phone-number is ignored on snapshot load and About keeps the old
// (or default +1 555) number. Cold boot once when the number changed
// since it was last verified inside the phone (appliedPhoneNumber).
function needsColdBootForNumber(inst) {
  const want = emulatorPhoneNumber(inst && inst.settings && inst.settings.phoneNumber);
  if (!want) return false;
  return String((inst && inst.appliedPhoneNumber) || '') !== want;
}
// Parse line1 (MSISDN) out of `dumpsys telephony.registry` / `dumpsys phone`.
function parseLine1Number(text) {
  const t = String(text || '');
  const m = t.match(/mLine1Number\s*[=:]\s*([+0-9][0-9 \-]*)/i) ||
            t.match(/line1Number\s*[=:]\s*([+0-9][0-9 \-]*)/i) ||
            t.match(/MSISDN\s*[=:]\s*([+0-9][0-9 \-]*)/i);
  return m ? m[1].replace(/\D/g, '') : '';
}
function line1Matches(wantDigits, gotDigits) {
  const w = String(wantDigits || '').replace(/\D/g, '');
  const g = String(gotDigits || '').replace(/\D/g, '');
  if (!w || !g) return false;
  return w === g || w.endsWith(g) || g.endsWith(w);
}
function launchArgs(settings, avdId, port, opts) {
  const s = validateSettings(settings);
  const args = ['-avd', String(avdId), '-port', String(port),
    '-gpu', 'host', '-accel', 'on', '-no-boot-anim',
    '-memory', String(s.ram), '-cores', String(s.cpu),
    '-scale', String(windowScale(s))];
  // Brand mode needs a writable system partition so build.prop identity
  // can be edited (persisted per-AVD) and About shows the brand model.
  if (s.brandMode === 'brand') args.push('-writable-system');
  const emuNumber = emulatorPhoneNumber(s.phoneNumber);
  if (emuNumber) args.push('-phone-number', emuNumber);
  if (opts && opts.coldBoot) args.push('-no-snapshot-load');
  return args;
}

// Assign the lowest free even emulator console port starting at 5554.
function assignPort(usedPorts) {
  const used = new Set((usedPorts || []).map(Number));
  let port = 5554;
  while (used.has(port) || used.has(port + 1)) port += 2;
  return port;
}

function configOverrides(settings) {
  const s = validateSettings(settings);
  return {
    'hw.ramSize': String(s.ram),
    'hw.cpu.ncore': String(s.cpu),
    'hw.lcd.width': String(s.width),
    'hw.lcd.height': String(s.height),
    'hw.lcd.density': String(s.dpi),
    'disk.dataPartition.size': s.storage + 'M',
    'hw.keyboard': 'yes',
    'hw.gpu.enabled': 'yes',
    'hw.gpu.mode': 'host',
    'PlayStore.enabled': s.brandMode === 'brand' ? 'no' : 'yes',
    'fastboot.forceColdBoot': 'no',
    'hw.audioInput': 'yes',
    'hw.audioOutput': 'yes',
    'hw.camera.back': 'virtualscene',
    'hw.camera.front': 'emulated',
    'hw.accelerometer': 'yes',
    'hw.gps': 'yes',
    'hw.sensors.orientation': 'yes',
    'hw.device.manufacturer': s.manufacturer,
    'hw.device.name': s.model,
    'hw.gsmModem': 'yes',
    'showDeviceFrame': 'no',
  };
}

function applyConfigOverrides(iniText, overrides) {
  const lines = String(iniText || '').split(/\r?\n/);
  const remaining = new Map(Object.entries(overrides || {}));
  const out = lines.map((line) => {
    const m = line.match(/^\s*([^=#\s][^=]*?)\s*=/);
    if (m && remaining.has(m[1].trim())) {
      const key = m[1].trim();
      const value = remaining.get(key);
      remaining.delete(key);
      return key + '=' + value;
    }
    return line;
  });
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  for (const [key, value] of remaining) out.push(key + '=' + value);
  return out.join('\n') + '\n';
}

function avdPointerIni(avdId, avdHomeWinPath, api) {
  const sep = avdHomeWinPath.includes('\\') ? '\\' : '/';
  const base = avdHomeWinPath.replace(/[\\/]+$/, '');
  return [
    'avd.ini.encoding=UTF-8',
    'path=' + base + sep + avdId + '.avd',
    'path.rel=avd' + sep + avdId + '.avd',
    'target=android-' + (api || DEFAULT_API),
    '',
  ].join('\n');
}

// Guardrail: is this RAM choice / running total sensible for the PC?
function ramWarnings(phoneRamMB, runningRamMB, pcRamMB) {
  const warnings = [];
  if (pcRamMB > 0 && phoneRamMB > pcRamMB) {
    warnings.push('এই phone-এর RAM (' + Math.round(phoneRamMB / 1024) + ' GB) তোমার computer-এর মোট RAM (' +
      Math.round(pcRamMB / 1024) + ' GB)-এর চেয়েও বেশি! Phone চলবে না বা computer hang করবে। RAM কমাও বন্ধু।');
  } else if (pcRamMB > 0 && phoneRamMB > pcRamMB * 0.6) {
    warnings.push('সাবধান: এই phone computer-এর RAM-এর বড় অংশ খেয়ে ফেলবে। অন্য কাজ slow হতে পারে।');
  }
  if (pcRamMB > 0 && runningRamMB > pcRamMB * 0.75) {
    warnings.push('সাবধান: চলমান phone গুলো মিলে computer-এর RAM-এর 75%-এর বেশি খাচ্ছে। Computer slow/hang হতে পারে। একটা phone বন্ধ করে চালাও।');
  }
  return warnings;
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
  return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

// ---------- sdkmanager progress / log cleaning / retry (v2) ----------
// sdkmanager writes progress with \r and lines like:
//   [====                ] 16% Downloading emulator-windows_x64-36.4.9.zip...
//   [==========          ] 55% Unzipping... android-36/...
// Those belong in the progress bar, never dumped raw into the log.

function stripAnsi(text) {
  return String(text == null ? '' : text).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

// Friendly Bengali stage name for a raw sdkmanager line.
function sdkStageLabel(line) {
  const s = String(line || '').toLowerCase();
  const installing = /unzipping|installing|extracting/.test(s);
  if (/emulator/.test(s)) return installing ? 'Android engine বসানো হচ্ছে' : 'Android engine download হচ্ছে';
  if (/system-images|google_apis|android-\d+/.test(s)) {
    return installing ? 'Phone-এর Android system বসানো হচ্ছে' : 'Phone-এর Android system download হচ্ছে';
  }
  if (/platform-tools/.test(s)) return installing ? 'Phone connect-এর tool বসানো হচ্ছে' : 'Phone connect-এর tool download হচ্ছে';
  if (/platforms/.test(s)) return installing ? 'Android system file বসানো হচ্ছে' : 'Android system file download হচ্ছে';
  if (installing) return 'Download শেষ, এখন বসানো হচ্ছে';
  if (/downloading|fetching/.test(s)) return 'Download হচ্ছে';
  return null;
}

// Returns { percent, label } for a progress line, else null.
function parseSdkProgress(rawLine) {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;
  const m = line.match(/(\d{1,3})\s*%/);
  const stage = sdkStageLabel(line);
  if (!m && !stage) return null;
  if (!m && !/^(downloading|unzipping|installing|fetching)\b/i.test(line.replace(/^[[=\s\]]+/, ''))) return null;
  const percent = m ? Math.min(100, Math.max(0, Number(m[1]))) : null;
  return { percent, label: stage || 'Download হচ্ছে' };
}

function isProgressSpam(rawLine) {
  const line = stripAnsi(rawLine).trim();
  if (!line) return true;
  if (/^[[=\s\]]+$/.test(line)) return true; // bare progress bar
  return parseSdkProgress(line) !== null;
}

// Split a streamed chunk on \r AND \n (progress overwrites use \r),
// drop progress spam + blanks, return clean log lines only.
function cleanLogLines(chunk) {
  const out = [];
  for (const part of stripAnsi(chunk).split(/[\r\n]+/)) {
    const line = part.trim();
    if (!line || isProgressSpam(line)) continue;
    if (out.length && out[out.length - 1] === line) continue;
    out.push(line);
  }
  return out;
}

function isDownloadFailure(text) {
  return /failed to download|warning:.*download|unknownhost|socketexception|connection (reset|refused|timed out)|timed out|network is unreachable|unable to (download|connect)/i
    .test(String(text || ''));
}

// Retry an async step (download/install). fn(attempt) may throw to retry.
// opts: { attempts=3, delayMs=4000, sleep, onRetry(err, nextAttempt, attempts) }
async function withRetry(fn, opts) {
  const o = opts || {};
  const attempts = Math.max(1, o.attempts || 3);
  const delayMs = o.delayMs == null ? 4000 : o.delayMs;
  const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= attempts) break;
      if (o.onRetry) o.onRetry(err, attempt + 1, attempts);
      await sleep(delayMs * attempt);
    }
  }
  throw lastErr;
}


// Quote one argument for a Windows .bat invoked through cmd.exe, so paths
// with spaces (e.g. "D:\\MSRPlay v2\\engine\\...") survive intact.
function quoteWinArg(arg) {
  const a = String(arg);
  if (a === '') return '""';
  if (!/[\s"&|<>^%;]/.test(a)) return a;
  return '"' + a.replace(/"/g, '\\"') + '"';
}
function batCommandLine(batPath, args) {
  return [quoteWinArg(batPath)].concat((args || []).map(quoteWinArg)).join(' ');
}

// ---------- hardware acceleration (WHPX) ----------
// AEHD is deprecated/sunset 2026-12-31 and removed from SDK repository
// metadata; Google's current Windows path is Windows Hypervisor Platform.
function isAccelError(text) {
  return /requires hardware acceleration|hypervisor driver is not installed|no usable.*hypervisor|accel.*not.*(installed|usable)/i.test(String(text || ''));
}
function parseAccelCheck(output) {
  const s = String(output || '');
  const usable = /is installed and usable|WHPX.*usable|AEHD.*usable|GVM.*usable/i.test(s) && !/not usable|not installed/i.test(s);
  let provider = null;
  if (/WHPX/i.test(s)) provider = 'WHPX';
  else if (/AEHD/i.test(s)) provider = 'AEHD';
  else if (/GVM/i.test(s)) provider = 'GVM';
  return { usable, provider, raw: s.trim() };
}
// Plain verdict for the UI: is acceleration on or off right now?
function accelVerdict(status) {
  if (!status || !status.checked) return { state: 'unknown', label: 'Acceleration: check হচ্ছে…' };
  if (status.usable) return { state: 'on', label: 'Acceleration চালু আছে ✅' + (status.provider ? ' (' + status.provider + ')' : '') };
  return { state: 'off', label: 'Acceleration বন্ধ আছে ❌' };
}
// PowerShell script run elevated: enable WHPX + Virtual Machine Platform.
function accelFixPsScript() {
  return [
    "$ErrorActionPreference='Continue'",
    "Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All -NoRestart | Out-Null",
    "Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All -NoRestart | Out-Null",
    "bcdedit /set hypervisorlaunchtype auto | Out-Null",
    "$f = Get-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform",
    "if ($f.State -eq 'Enabled') { exit 0 } else { exit 2 }",
  ].join('; ');
}


// ---------- Brand About Mode + auto-arrange grid ----------
// Play Store images lock ro.product.* (About shows sdk_gphone64). Brand
// mode uses the google_apis (non-Play-Store) image: adb root works there,
// and with -writable-system the app can edit build.prop identity lines and
// reboot so About shows the chosen brand model. Trade-off: no Play Store,
// APK install still works. ro.* setprop alone does NOT work (immutable).
const BRAND_MODES = [
  { id: 'play', label: 'Play Store Mode', tag: 'google_apis_playstore' },
  { id: 'brand', label: 'Brand About Mode', tag: 'google_apis' },
];
function brandMode(id) { return BRAND_MODES.find((m) => m.id === id) || BRAND_MODES[0]; }
function imageTag(mode) { return brandMode(mode).tag; }
function brandColor(brand) {
  const colors = { Google:[66,133,244], Samsung:[20,40,160], Oppo:[0,150,90], OnePlus:[235,0,40],
    Vivo:[65,95,255], Xiaomi:[255,105,0], Realme:[255,200,0], Infinix:[0,180,120],
    Tecno:[0,110,255], Motorola:[90,60,180], Honor:[0,160,200], Nothing:[60,60,60] };
  return colors[brand] || [40,90,200];
}
// Identity props written into build.prop files in Brand mode.
function brandIdentityProps(profile) {
  const p = profile || brandProfile('pixel_7');
  const device = String(p.model).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return {
    'ro.product.model': p.model,
    'ro.product.manufacturer': p.manufacturer,
    'ro.product.brand': p.brand,
    'ro.product.device': device,
    'ro.product.name': device,
  };
}
// Shell script (run via adb shell as root) rewriting identity lines in
// every partition build.prop that exists. Values are sanitized first.
function brandPropShellScript(profile) {
  const props = brandIdentityProps(profile);
  const clean = (v) => String(v).replace(/[^A-Za-z0-9 ()_.-]/g, '');
  const parts = ['system', 'product', 'system_ext', 'vendor', 'odm'];
  const cmds = [];
  for (const [key, value] of Object.entries(props)) {
    const suffix = key.replace('ro.product.', '');
    const keys = [key].concat(parts.map((pt) => 'ro.product.' + pt + '.' + suffix));
    for (const k of keys) {
      cmds.push('grep -q "^' + k + '=" $f 2>/dev/null && sed -i "s|^' + k + '=.*|' + k + '=' + clean(value) + '|" $f 2>/dev/null || echo "' + k + '=' + clean(value) + '" >> $f 2>/dev/null');
    }
  }
  return 'for f in /system/build.prop /product/build.prop /system_ext/build.prop /vendor/build.prop /odm/etc/build.prop; do ' +
    '[ -f "$f" ] || continue; ' + cmds.join('; ') + '; done; echo MSR_BRAND_DONE';
}
// LDPlayer-like tiling: 2 side by side full height, 4 in a row,
// 6 = 4+2, 8 = 4+4, 12 = 4+4+4. Window width keeps phone aspect and
// adds the fixed side toolbar (~56px) + title bar (~32px).
const TOOLBAR_W = 56; const TITLE_H = 32;
function gridCols(n) { if (n <= 1) return 1; if (n === 2) return 2; return Math.min(4, n); }
function gridLayout(count, workArea, aspects) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const wa = workArea || {};
  const W = Number(wa.width) > 0 ? Number(wa.width) : 1920;
  const H = Number(wa.height) > 0 ? Number(wa.height) : 1040;
  const ox = Number(wa.x) || 0; const oy = Number(wa.y) || 0;
  if (!n) return { cols: 0, rows: 0, cells: [] };
  const cols = gridCols(n); const rows = Math.ceil(n / cols);
  // LDPlayer tight pack (William: phones touching, NO gaps): the
  // emulator window keeps the phone aspect, so forcing cell width AND
  // height made it shrink inside the cell leaving big gaps. Instead
  // size every phone from its aspect, then pack cells (phone + white
  // bar) touching each other, block centered in the work area.
  const aspect = (aspects && Number(aspects[0]) > 0) ? Number(aspects[0]) : 720 / 1280;
  const barW = 64; // white side bar area included in each cell
  const cellW = Math.floor(W / cols); const cellH = Math.floor(H / rows);
  let phoneW = Math.min(cellW - barW, Math.floor((cellH - TITLE_H) * aspect));
  phoneW = Math.max(160, phoneW);
  let phoneH = Math.floor(phoneW / aspect) + TITLE_H;
  if (phoneH > cellH) { phoneH = cellH; phoneW = Math.floor((phoneH - TITLE_H) * aspect); }
  if (cellH - phoneH <= 2) phoneH = cellH; // rounding: full height
  const totalW = cols * (phoneW + barW);
  const totalH = rows * phoneH;
  const startX = ox + Math.max(0, Math.floor((W - totalW) / 2));
  const startY = oy + Math.max(0, Math.floor((H - totalH) / 2));
  const cells = [];
  for (let i = 0; i < n; i++) {
    const col = i % cols; const row = Math.floor(i / cols);
    cells.push({
      x: startX + col * (phoneW + barW), y: startY + row * phoneH,
      width: phoneW + barW, height: phoneH, col, row,
    });
  }
  return { cols, rows, cells, phoneW, phoneH, barW };
}
// Floating side strip: ONE bar only (v4.5). Google's white toolbar is a
// SEPARATE window docked beside the emulator window. Guessing its
// position left a gap with white showing underneath (William
// 2026-12-26), so the watcher now enumerates the real toolbar window
// (same process as the emulator, narrow + tall, at the right edge) and
// reports its exact rect. The dark bar covers that rect exactly and
// extends left to the phone edge if there is any gap: zero gap,
// corner-attached, white fully covered, full phone height.
// GetWindowRect gives PHYSICAL pixels; Electron setBounds wants DIP,
// so main converts with the display scaleFactor (125% scaling was a
// second cause of the gap/offset).
const STRIP_W = 64;
function pickToolbarWindow(windows, mainRect) {
  const m = mainRect || {};
  const right = (Number(m.x) || 0) + (Number(m.width) || 0);
  const top = Number(m.y) || 0;
  let best = null; let bestScore = Infinity;
  for (const w of windows || []) {
    if (!w || w.minimized) continue;
    const width = Number(w.width) || 0; const height = Number(w.height) || 0;
    const x = Number(w.x) || 0; const y = Number(w.y) || 0;
    if (width < 28 || width > 140 || height < 200) continue;
    if (x < right - 24 || x > right + 40) continue;
    if (y < top - 40 || y > top + 240) continue;
    if (m.pid && w.pid && Number(w.pid) !== Number(m.pid)) continue;
    if (x === (Number(m.x) || 0) && width === (Number(m.width) || 0)) continue;
    const score = Math.abs(x - right) * 4 - Math.min(height, 1200) / 10;
    if (score < bestScore) { bestScore = score; best = { x, y, width, height }; }
  }
  return best;
}
function stripRect(emuRect, toolbarRect) {
  const r = emuRect || {};
  const emuRight = Math.round((Number(r.x) || 0) + (Number(r.width) || 400));
  const y = Math.round(Number(r.y) || 0);
  const height = Math.round(Number(r.height) || 800);
  const tb = toolbarRect && Number(toolbarRect.width) > 0 ? toolbarRect : null;
  // ONE white bar only: flush at the phone right edge, wide enough to
  // cover Google's whole toolbar (to its right edge + margin), full
  // phone height. Google bar must never peek beside ours.
  const x = emuRight - 2;
  const tbRight = tb ? Math.round(Number(tb.x) || 0) + Math.round(Number(tb.width) || 0) : 0;
  const width = Math.max(72, tbRight - x + 4);
  return { x, y, width, height };
}
function physicalToDipRect(rect, scaleFactor) {
  const s = Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
  const r = rect || {};
  return {
    x: Math.round((Number(r.x) || 0) / s),
    y: Math.round((Number(r.y) || 0) / s),
    width: Math.max(1, Math.round((Number(r.width) || 0) / s)),
    height: Math.max(1, Math.round((Number(r.height) || 0) / s)),
  };
}
// Expanded Control panel: panel opens to the LEFT of the bar, bar stays
// exactly over the white toolbar.
function stripExpandedRect(emuRect, toolbarRect) {
  const bar = stripRect(emuRect, toolbarRect);
  return { x: bar.x - 244, y: bar.y, width: 244 + bar.width, height: bar.height };
}
// Strip visibility (v4.2): show only while a phone (any emulator window,
// so grid phones keep their bars) or the strip itself is foreground.
// Switching to another app/tab hides every strip instantly — it must
// never float over other apps. Minimized phone hides its strip.
function stripVisibility(opts) {
  const o = opts || {};
  if (o.minimized) return false;
  const fg = String(o.fgTitle || '');
  if (!fg) return true;
  if (fg.includes('Android Emulator')) return true;
  if (fg.includes('MSRPlay Control')) return true; // strip itself only
  // Manager window (title exactly MSRPlay) on top: phone is behind it,
  // bar must hide, never float over the manager (William 2026-12-26).
  return false;
}
// Emulator window title on user's PC (screenshot 2026-12-25 22:23):
// "Android Emulator - MSR-Phone-1:5556". Parse tolerantly: any dash
// variant, extra text around it, trailing spaces — never anchored so a
// small title change cannot silently kill the side bar again.
function parseEmulatorTitle(title) {
  const m = String(title || '').match(/Android Emulator\s*[-\u2013\u2014]\s*(.+?):(\d{4,5})\b/);
  if (!m) return null;
  return { id: m[1].trim(), port: Number(m[2]) };
}
function stripScale(height) {
  const h = Number(height) || 800;
  return Math.round(Math.min(1.6, Math.max(0.55, h / 900)) * 100) / 100;
}
// Persistent PowerShell: prints one JSON line per emulator window every
// 300ms so strips follow move/resize/minimize without spawning repeatedly.
function windowWatchPsScript() {
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    'Add-Type @"',
    'using System; using System.Text; using System.Runtime.InteropServices;',
    'public class MsrWatch {',
    '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
    '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
    '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
    '}',
    '"@',
    '[Console]::WriteLine("MSR_WATCH_READY"); [Console]::Out.Flush()',
    'try {',
    'while ($true) {',
    '  $fgSb = New-Object Text.StringBuilder 512',
    '  [void][MsrWatch]::GetWindowText([MsrWatch]::GetForegroundWindow(), $fgSb, 512)',
    '  $fgTitle = $fgSb.ToString()',
    '  $wins = New-Object System.Collections.ArrayList',
    '  $cb = [MsrWatch+EnumProc]{ param($h,$l)',
    '    if (-not [MsrWatch]::IsWindowVisible($h)) { return $true }',
    '    $sb = New-Object Text.StringBuilder 512',
    '    [void][MsrWatch]::GetWindowText($h, $sb, 512)',
    '    $csb = New-Object Text.StringBuilder 256',
    '    [void][MsrWatch]::GetClassName($h, $csb, 256)',
    '    $r = New-Object MsrWatch+RECT',
    '    [void][MsrWatch]::GetWindowRect($h, [ref]$r)',
    '    $pid2 = [uint32]0',
    '    [void][MsrWatch]::GetWindowThreadProcessId($h, [ref]$pid2)',
    '    [void]$wins.Add(@{ title=$sb.ToString(); cls=$csb.ToString(); pid=[int]$pid2; x=$r.Left; y=$r.Top; width=($r.Right-$r.Left); height=($r.Bottom-$r.Top); minimized=[bool][MsrWatch]::IsIconic($h) })',
    '    return $true',
    '  }',
    '  [void][MsrWatch]::EnumWindows($cb, [IntPtr]::Zero)',
    '  foreach ($m in $wins) {',
    '    if (-not $m.title.Contains("Android Emulator")) { continue }',
    '    if ($m.width -lt 150) { continue }',
    '    $right = $m.x + $m.width',
    '    $tb = $null; $best = 1e18',
    '    foreach ($w in $wins) {',
    '      if ($w.pid -ne $m.pid -or $w.minimized) { continue }',
    '      if ($w.width -lt 28 -or $w.width -gt 180 -or $w.height -lt 200) { continue }',
    '      if ($w.x -lt ($right - 60) -or $w.x -gt ($right + 80)) { continue }',
    '      if ($w.y -lt ($m.y - 40) -or $w.y -gt ($m.y + 240)) { continue }',
    '      $score = [Math]::Abs($w.x - $right) * 4 - [Math]::Min($w.height, 1200) / 10',
    '      if ($score -lt $best) { $best = $score; $tb = $w }',
    '    }',
    '    $o = @{ title=$m.title; pid=$m.pid; x=$m.x; y=$m.y; width=$m.width; height=$m.height; minimized=[bool]$m.minimized; fgTitle=$fgTitle }',
    '    if ($tb) { $o.tbx=$tb.x; $o.tby=$tb.y; $o.tbw=$tb.width; $o.tbh=$tb.height; $o.tbcls=$tb.cls; $o.tbtitle=$tb.title }',
    '    [Console]::WriteLine(($o | ConvertTo-Json -Compress))',
    '  }',
    '  [Console]::WriteLine("MSR_TICK"); [Console]::Out.Flush()',
    '  Start-Sleep -Milliseconds 60',
    '}',
    '} catch { [Console]::WriteLine("MSR_WATCH_ERROR " + $_.Exception.Message); [Console]::Out.Flush() }',
  ].join('\n');
}
// PowerShell that finds emulator windows by exact title prefix and moves
// them with user32 SetWindowPos. Titles look like:
// "Android Emulator - MSR-Phone-1:5554"
function arrangePsScript(windows) {
  const items = (windows || []).map((w) =>
    '  @{ Title = ' + JSON.stringify(String(w.title)) + '; Id = ' + JSON.stringify(String(w.id || '')) + '; X = ' + Math.round(w.x) +
    '; Y = ' + Math.round(w.y) + '; W = ' + Math.round(w.width) + '; H = ' + Math.round(w.height) + ' }'
  ).join(',\n');
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    'Add-Type @"',
    'using System; using System.Text; using System.Runtime.InteropServices;',
    'public class MsrWin {',
    '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
    '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);',
    '}',
    '"@',
    '$targets = @(',
    items,
    ')',
    '$found = @{}',
    'for ($try = 0; $try -lt 5 -and $found.Count -lt $targets.Count; $try++) {',
    '[MsrWin]::EnumWindows({ param($h,$l)',
    '  if (-not [MsrWin]::IsWindowVisible($h)) { return $true }',
    '  $sb = New-Object Text.StringBuilder 512',
    '  [void][MsrWin]::GetWindowText($h, $sb, 512)',
    '  $title = $sb.ToString()',
    '  foreach ($t in $targets) { if ($title.StartsWith($t.Title) -or ($t.Id -and $title.Contains($t.Id))) { $found[$t.Title] = $h } }',
    '  return $true',
    '}, [IntPtr]::Zero) | Out-Null',
    'if ($found.Count -lt $targets.Count) { Start-Sleep -Milliseconds 700 }',
    '}',
    '$moved = 0',
    'foreach ($t in $targets) {',
    '  $h = $found[$t.Title]',
    '  if ($h) { [void][MsrWin]::ShowWindow($h, 9); [void][MsrWin]::SetWindowPos($h, [IntPtr]::Zero, $t.X, $t.Y, $t.W, $t.H, 0x0040); $moved++ }',
    '}',
    'Write-Output ("MSR_ARRANGED " + $moved + "/" + $targets.Count)',
  ].join('\n');
}

// ---------- batch clone ----------
// Clone names: "<name> Copy", "<name> Copy 2", "<name> Copy 3", ...
// skipping any name that already exists (case-insensitive).
const MAX_CLONE_BATCH = 20;
function clampCloneCount(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_CLONE_BATCH, Math.max(1, n));
}
function cloneNames(baseName, count, existingNames) {
  const taken = new Set((existingNames || []).map((s) => String(s).toLowerCase()));
  const base = sanitizeDisplayName(baseName) || 'MSR Phone';
  const out = [];
  let n = 1;
  while (out.length < clampCloneCount(count)) {
    const suffix = n === 1 ? ' Copy' : ' Copy ' + n;
    const name = sanitizeDisplayName(base.slice(0, 40 - suffix.length) + suffix);
    n += 1;
    if (taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}
// Full plan: unique display names + unique AVD ids, in creation order.
function clonePlan(baseName, count, existingNames, existingIds) {
  const ids = (existingIds || []).slice();
  return cloneNames(baseName, count, existingNames).map((name) => {
    const id = avdIdFromName(name, ids);
    ids.push(id);
    return { name, id };
  });
}
// Guardrail only — warn, never block. RAM if ALL clones run at once,
// disk roughly count x per-phone storage.
function cloneGuardrail(count, phoneRamMB, pcRamMB, storageMB) {
  const c = clampCloneCount(count);
  const notes = [];
  if (pcRamMB > 0 && phoneRamMB > 0 && c * phoneRamMB > pcRamMB * 0.75) {
    const fit = Math.max(1, Math.floor((pcRamMB * 0.75) / phoneRamMB));
    notes.push(c + 'টা phone একসাথে চালালে RAM-এ ধরবে না — একসাথে প্রায় ' + fit +
      'টা চালানো যাবে। Clone করা যাবে, চালানোর সময় কয়েকটা করে চালিও।');
  }
  if (storageMB > 0 && c >= 4) {
    notes.push('Disk-এ প্রায় ' + Math.round((c * storageMB) / 1024) + ' GB পর্যন্ত জায়গা লাগতে পারে।');
  }
  return notes.join(' ');
}
// Progress state for the dashboard banner. done = finished OK,
// failed = names that failed, current = name being copied right now.
function cloneProgressLabel(batch) {
  if (!batch || !batch.total) return '';
  const finished = (batch.done || 0) + ((batch.failed || []).length);
  if (batch.active) {
    return 'Clone হচ্ছে ' + Math.min(finished + 1, batch.total) + '/' + batch.total +
      (batch.currentName ? ' — ' + batch.currentName + ' তৈরি হচ্ছে' : '') +
      ((batch.failed || []).length ? ' · ' + batch.failed.length + 'টা হয়নি' : '');
  }
  if (batch.cancelled) return 'Clone বাতিল — ' + (batch.done || 0) + '/' + batch.total + 'টা তৈরি হয়েছে।';
  if ((batch.failed || []).length) {
    return 'Clone শেষ — ' + (batch.done || 0) + '/' + batch.total + 'টা তৈরি, ' +
      batch.failed.length + 'টা হয়নি: ' + batch.failed.join(', ');
  }
  return 'Clone শেষ — ' + (batch.done || 0) + 'টা phone তৈরি হয়ে গেছে।';
}
// Non-blocking rule: while a batch runs, only the SOURCE phone is locked
// (its files are being copied); every other phone stays fully usable.
function cloneLockedIds(batch) {
  return batch && batch.active && batch.sourceId ? [batch.sourceId] : [];
}

// ---------- instant Start/Stop (optimistic UI) ----------
// Renderer flips the card immediately on click, before the backend
// confirms. overrides: { [id]: 'starting'|'stopped' }.
function optimisticStatus(serverStatus, override) {
  if (override === 'stopped') return 'stopped';
  if (override === 'starting') return serverStatus === 'running' ? 'running' : 'starting';
  return serverStatus;
}
// Drop an override once the server state agrees with it (or the phone
// vanished), so stale optimism never sticks.
function pruneOptimistic(overrides, instances) {
  const out = {};
  for (const [id, ov] of Object.entries(overrides || {})) {
    const inst = (instances || []).find((i) => i.id === id);
    if (!inst) continue;
    if (ov === 'stopped' && inst.status === 'stopped') continue;
    if (ov === 'starting' && inst.status !== 'stopped') continue;
    out[id] = ov;
  }
  return out;
}

// ---------- quit: close every background phone ----------
// entries: [{ id, port, pid, exited }] from running + stopping maps.
// Returns deduped kill targets so app quit leaves no orphan emulator.
function quitKillPlan(entries) {
  const seen = new Set();
  const plan = [];
  for (const e of entries || []) {
    if (!e || e.exited) continue;
    const key = e.pid ? 'pid:' + e.pid : 'port:' + e.port;
    if (seen.has(key)) continue;
    seen.add(key);
    plan.push({ id: e.id || null, port: e.port || null, pid: e.pid || null });
  }
  return plan;
}

// ---------- generate/clone must not disturb running phones ----------
// While any phone is generating/cloning, auto-arrange must not move,
// hide or re-tile running phone windows. Only the user's own grid-icon
// press (manual) may arrange during generation.
function autoArrangeAllowed(generating, reason) {
  if (reason === 'manual') return true;
  return !generating;
}
// Side strip hide decision: a missed watcher tick (heavy disk/CPU while
// generating) must never hide the strip/phone. Hide only on explicit
// minimize, or after 3 consecutive misses while NOT generating.
function stripHideDecision(opts) {
  const o = opts || {};
  if (o.minimized) return true;
  if (o.generating) return false;
  return (o.missedTicks || 0) >= 3;
}

// ---------- installer: close MSRPlay itself before updating ----------
// user kept hitting "[STOP] MSRPlay running" because the app/phones
// stay open in the background. The v3.5 installer closes them itself.
// Match ONLY processes whose exe path or command line contains MSRPlay:
// the manager (MSRPlay.exe, incl. Electron children/strip windows) and
// phone emulators from the MSRPlay engine (emulator.exe /
// qemu-system-x86_64*). LDPlayer (dnplayer.exe etc.) and other
// emulators (Android Studio emulator.exe without MSRPlay in its path)
// must never be touched.
function installerKillMatch(proc) {
  if (!proc) return false;
  const name = String(proc.name || '').toLowerCase();
  const hay = (String(proc.path || '') + ' ' + String(proc.commandLine || '')).toLowerCase();
  if (!hay.includes('msrplay')) return false;
  if (name === 'msrplay.exe') return true;
  if (name === 'emulator.exe') return true;
  if (name.startsWith('qemu-system-x86_64')) return true;
  return false;
}
// Kill order: manager first (so it cannot restart phones), then phones.
function installerKillPlan(procs) {
  const matched = (procs || []).filter(installerKillMatch);
  const rank = (p) => (String(p.name || '').toLowerCase() === 'msrplay.exe' ? 0 : 1);
  return matched.slice().sort((a, b) => rank(a) - rank(b) || (a.pid || 0) - (b.pid || 0));
}

// ৬ ফোন হালকা Mode: animations off on boot (adb settings), saves CPU/GPU
// on every phone so 6 can run together on a 16 GB PC like LDPlayer.
function lightModeAdbCommands() {
  return [
    ['shell', 'settings', 'put', 'global', 'window_animation_scale', '0'],
    ['shell', 'settings', 'put', 'global', 'transition_animation_scale', '0'],
    ['shell', 'settings', 'put', 'global', 'animator_duration_scale', '0'],
  ];
}

// Mobile Data mode: WiFi off + cellular data on, so status bar shows
// data/5G and apps see TRANSPORT_CELLULAR. Traffic still goes through
// PC WiFi/NAT (emulator virtual modem). Toggle off restores WiFi.
function mobileDataAdbCommands(on) {
  return on ? [
    ['shell', 'settings', 'put', 'global', 'mobile_data', '1'],
    ['shell', 'svc', 'data', 'enable'],
    ['shell', 'svc', 'wifi', 'disable'],
  ] : [
    ['shell', 'svc', 'wifi', 'enable'],
    ['shell', 'settings', 'put', 'global', 'mobile_data', '0'],
  ];
}

// v4 quit fallback: PowerShell that force-kills ONLY emulator/qemu
// processes whose path/command line contains MSRPlay (our engine).
// Manager (MSRPlay.exe) is NOT matched here — it is already quitting.
// LDPlayer / Android Studio emulators have no MSRPlay in path: untouched.
function quitKillPsScript() {
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    'Get-CimInstance Win32_Process | Where-Object {',
    "  ($_.Name -eq 'emulator.exe' -or $_.Name -like 'qemu-system-x86_64*') -and",
    "  (($_.ExecutablePath + ' ' + $_.CommandLine) -match 'MSRPlay')",
    '} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }',
    '[Console]::WriteLine("MSR_QUIT_KILL_DONE")',
  ].join('\n');
}

// Clipboard sync PC<->phone (v5.1): text travels base64 through a tiny
// dex helper (ClipboardManager via app_process); Android 9 emulator has
// no host clipboard sharing. Pure decision logic, unit-tested.
function clipEncode(text) { return Buffer.from(String(text || ''), 'utf8').toString('base64'); }
function clipDecode(b64) { try { return Buffer.from(String(b64 || ''), 'base64').toString('utf8'); } catch (_) { return ''; } }
function clipShouldPush(pcText, lastPushed) {
  const t = String(pcText || '');
  return !!t && t.length <= 8000 && t !== String(lastPushed || '');
}
function clipShouldPull(phoneText, pcText, lastPushed) {
  const t = String(phoneText || '');
  return !!t && t.length <= 8000 && t !== String(pcText || '') && t !== String(lastPushed || '');
}

module.exports = {
  ANDROID_VERSIONS, DEFAULT_API, RAM_OPTIONS, CPU_OPTIONS, RESOLUTIONS,
  STORAGE_OPTIONS, DEFAULT_STORAGE_MB, NORMAL_STORAGE_MB, diskNeedMB, diskPreflight, DPI_OPTIONS, DEVICE_PROFILES, BRAND_PROFILES, PERF_PRESETS,
  brandProfile, perfPreset, applyPreset, multiPhoneEstimate, sanitizePhoneNumber, emulatorPhoneNumber, formatPhoneNumber, needsColdBootForNumber, parseLine1Number, line1Matches, deviceNameArg, normalizeInstance, launchArgs,
  WINDOW_SIZES, DEFAULT_WINDOW_SIZE, windowSizePreset, windowScale, emulatorUserIni, syncPanelState,
  systemImagePackage, androidLabel, sanitizeDisplayName, avdIdFromName,
  validateSettings, assignPort, configOverrides, applyConfigOverrides,
  avdPointerIni, ramWarnings, formatBytes,
  stripAnsi, sdkStageLabel, parseSdkProgress, isProgressSpam, cleanLogLines,
  isDownloadFailure, withRetry, quoteWinArg, batCommandLine,
  isAccelError, parseAccelCheck, accelVerdict, accelFixPsScript,
  BRAND_MODES, brandMode, imageTag, brandColor, brandIdentityProps, brandPropShellScript,
  TOOLBAR_W, TITLE_H, gridCols, gridLayout, arrangePsScript, stripRect, stripExpandedRect, stripVisibility, STRIP_W, stripScale, windowWatchPsScript, pickToolbarWindow, physicalToDipRect,
  MAX_CLONE_BATCH, clampCloneCount, cloneNames, clonePlan, cloneGuardrail,
  cloneProgressLabel, cloneLockedIds, optimisticStatus, pruneOptimistic,
  quitKillPlan, autoArrangeAllowed, stripHideDecision, clipEncode, clipDecode, clipShouldPush, clipShouldPull,
  installerKillMatch, installerKillPlan, parseEmulatorTitle, quitKillPsScript, lightModeAdbCommands, mobileDataAdbCommands,
};
