'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, screen, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const https = require('https');
const os = require('os');
const { spawn } = require('child_process');
const logic = require('./lib/logic');
const syncLib = require('./lib/sync');

const DEFAULT_API = logic.DEFAULT_API; // Android 16
const JRE_URL = 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse';
const CMDLINE_URL = 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip';
const SDK_PACKAGES = ['platform-tools', 'emulator', 'platforms;android-' + DEFAULT_API, logic.systemImagePackage(DEFAULT_API)];

// ---------- paths ----------
function dataRoot() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'MSRPlay');
  }
  return path.join(app.getPath('userData'), 'MSRPlay-data');
}
const ROOT = dataRoot();
// v2: the whole engine (JRE + Android SDK + Android 16) ships INSIDE the
// MSRPlay folder as engine/ — no Setup download. Phones/data stay in
// %LOCALAPPDATA%\MSRPlay exactly as v1, so existing phones survive.
// If the bundled engine is missing (exe moved alone), fall back to the
// v1 download-into-data-folder path.
function bundledEngineRoot() {
  const exeDir = path.dirname(process.execPath);
  const candidates = [
    path.join(exeDir, 'engine'),
    path.join(exeDir, '..', 'engine'),
    path.join(exeDir, 'MSRPlay-Lite', 'engine'),
    path.join(exeDir, 'MSRPlay', 'engine'),
    path.join(__dirname, '..', '..', 'engine'),
    path.join(__dirname, '..', '..', '..', 'engine'),
  ];
  for (const c of candidates) {
    // Any bundled Android image counts (Lite ships Android 9 google_apis
    // only): a complete pre-setup engine must never prompt a download.
    const hasImage = logic.ANDROID_VERSIONS.some((v) =>
      fs.existsSync(path.join(c, 'sdk', 'system-images', 'android-' + v.api,
        'google_apis_playstore', 'x86_64', 'system.img')) ||
      fs.existsSync(path.join(c, 'sdk', 'system-images', 'android-' + v.api,
        'google_apis', 'x86_64', 'system.img')));
    if (fs.existsSync(path.join(c, 'sdk', 'emulator', 'emulator.exe')) &&
        fs.existsSync(path.join(c, 'jre', 'bin', 'java.exe')) && hasImage) return c;
  }
  return null;
}
const BUNDLED_ENGINE = bundledEngineRoot();
const P = {
  root: ROOT,
  instancesFile: path.join(ROOT, 'instances.json'),
  syncFile: path.join(ROOT, 'sync.json'),
  engine: BUNDLED_ENGINE || path.join(ROOT, 'engine'),
  sdk: path.join(BUNDLED_ENGINE || path.join(ROOT, 'engine'), 'sdk'),
  jre: path.join(BUNDLED_ENGINE || path.join(ROOT, 'engine'), 'jre'),
  avdHome: path.join(ROOT, 'avd'),
  downloads: path.join(ROOT, 'engine', 'downloads'),
  bundled: !!BUNDLED_ENGINE,
};
P.javaExe = path.join(P.jre, 'bin', 'java.exe');
P.sdkManager = path.join(P.sdk, 'cmdline-tools', 'latest', 'bin', 'sdkmanager.bat');
P.avdManager = path.join(P.sdk, 'cmdline-tools', 'latest', 'bin', 'avdmanager.bat');
P.emulatorExe = path.join(P.sdk, 'emulator', 'emulator.exe');
P.adbExe = path.join(P.sdk, 'platform-tools', 'adb.exe');
function imageDir(api, mode) { return path.join(P.sdk, 'system-images', 'android-' + api, logic.imageTag(mode), 'x86_64'); }
function imageInstalled(api, mode) {
  // No mode = either image counts. Lite ships google_apis (brand) only;
  // checking only google_apis_playstore made a complete bundled engine
  // report 'not found' and start a needless download (2026-12-26).
  if (mode) return fs.existsSync(path.join(imageDir(api, mode), 'system.img'));
  return fs.existsSync(path.join(imageDir(api, 'brand'), 'system.img')) ||
    fs.existsSync(path.join(imageDir(api, 'play'), 'system.img'));
}

function ensureDirs() {
  const dirs = P.bundled ? [P.root, P.avdHome, P.downloads]
    : [P.root, P.engine, P.sdk, P.avdHome, P.downloads];
  for (const d of dirs) fs.mkdirSync(d, { recursive: true });
}

function childEnv() {
  return Object.assign({}, process.env, {
    JAVA_HOME: P.jre,
    ANDROID_HOME: P.sdk,
    ANDROID_SDK_ROOT: P.sdk,
    ANDROID_AVD_HOME: P.avdHome,
    PATH: [path.join(P.jre, 'bin'), path.join(P.sdk, 'platform-tools'), path.join(P.sdk, 'emulator'), process.env.PATH || ''].join(path.delimiter),
  });
}

// ---------- instances store ----------
let instances = [];
const running = new Map(); // id -> { proc, port, ready }
const stopping = new Map(); // id -> entry being killed (port stays reserved)
// Batch clone progress; runs in background, dashboard stays usable.
let cloneBatch = { active: false, sourceId: null, sourceName: '', total: 0, done: 0, failed: [], cancelled: false, currentName: '' };
// Phone generation (create / clone / copy / recreate) in progress.
// While generating, running phones must keep running untouched: no
// auto-arrange moving/hiding their windows, no strip hiding, no focus
// stealing, dashboard stays usable.
let generatingCount = 0;
function isGenerating() { return generatingCount > 0 || cloneBatch.active; }
async function withGenerating(fn) {
  generatingCount += 1;
  try { return await fn(); } finally { generatingCount -= 1; }
}
let setupInProgress = false;
let setupFailed = false; // last Setup attempt failed (download dropped etc.)
let accelNeeded = false; // Start failed: no hardware acceleration (WHPX off)
let accelFixInProgress = false;
let accelStatus = { checked: false, usable: null, provider: null, raw: '' };
// v3.3 strip diagnostic: সাহায্য-তে দেখা যাবে side bar তৈরি হয়েছে কিনা,
// না হলে কারণ। Screenshot-এ v2 UI দেখা মানে পুরনো code চলছিল —
// installer এখন সব install folder-এ লিখে verify করে।
let stripDiag = { ok: null, error: '', attached: 0 };
// Sync Control: one master phone mirrors touch/actions to selected followers.
const sync = { active: false, masterId: null, followerIds: [], proc: null, lastAction: null, savedMasterId: null, savedFollowerIds: [] };
function loadSyncSelection() {
  try {
    const raw = JSON.parse(fs.readFileSync(P.syncFile, 'utf8'));
    sync.savedMasterId = raw.masterId || null;
    sync.savedFollowerIds = Array.isArray(raw.followerIds) ? raw.followerIds : [];
  } catch (_) {}
}
function saveSyncSelection(masterId, followerIds) {
  sync.savedMasterId = masterId || null;
  sync.savedFollowerIds = followerIds || [];
  ensureDirs();
  fs.writeFileSync(P.syncFile, JSON.stringify({ masterId: sync.savedMasterId, followerIds: sync.savedFollowerIds }, null, 2), 'utf8');
}

function loadInstances() {
  try {
    const raw = JSON.parse(fs.readFileSync(P.instancesFile, 'utf8'));
    instances = Array.isArray(raw) ? raw : [];
  } catch (_) { instances = []; }
  // Drop entries whose AVD folder vanished (user deleted manually).
  let shrunkAny = false;
  instances = instances.filter((i) => fs.existsSync(path.join(P.avdHome, i.id + '.avd')))
    .map((i) => {
      const n = logic.normalizeInstance(i, { userdataExists: userdataExists(i) });
      if (n.storageShrunk) {
        shrunkAny = true;
        try { writeConfig(n); } catch (_) {}
        console.log('[storage] ' + n.name + ' storage 4 GB kora hoyeche (userdata chilo na)');
      }
      // Play Store migration: Lite Android 9 phones move to the
      // google_apis_playstore image (Play Store present). Snapshot is
      // dropped (image changed); userdata/apps stay.
      if (n.settings.android === 28 && n.settings.brandMode === 'brand' &&
          fs.existsSync(path.join(P.sdk, 'system-images', 'android-28', 'google_apis_playstore', 'x86_64', 'system.img'))) {
        n.settings.brandMode = 'play';
        shrunkAny = true;
        try { fs.rmSync(path.join(P.avdHome, n.id + '.avd', 'snapshots'), { recursive: true, force: true }); } catch (_) {}
        try { writeConfig(n); } catch (_) {}
        console.log('[playstore] ' + n.name + ' Play Store image-e geche');
      }
      return n;
    });
  if (shrunkAny) { try { saveInstances(); } catch (_) {} }
}
function saveInstances() {
  ensureDirs();
  fs.writeFileSync(P.instancesFile, JSON.stringify(instances, null, 2), 'utf8');
}

function engineStatus() {
  const parts = {
    jre: fs.existsSync(P.javaExe),
    cmdline: fs.existsSync(P.sdkManager),
    emulator: fs.existsSync(P.emulatorExe),
    adb: fs.existsSync(P.adbExe),
    systemImage: logic.ANDROID_VERSIONS.some((v) => imageInstalled(v.api)),
  };
  const images = {}; const brandImages = {};
  for (const v of logic.ANDROID_VERSIONS) { images[v.api] = imageInstalled(v.api); brandImages[v.api] = imageInstalled(v.api, 'brand'); }
  return { installed: Object.values(parts).every(Boolean), parts, images, brandImages, bundled: P.bundled };
}

function publicState() {
  const engine = engineStatus();
  if (engine.installed) setupFailed = false;
  return {
    engine,
    setupInProgress,
    setupFailed,
    accelNeeded,
    accelFixInProgress,
    accel: {
      checked: accelStatus.checked,
      usable: accelStatus.usable,
      provider: accelStatus.provider,
      label: logic.accelVerdict(accelStatus).label,
    },
    dataRoot: P.root,
    stripDiag: Object.assign({}, stripDiag, { attached: stripWindows.size }),
    cloneBatch: Object.assign({}, cloneBatch, {
      failed: cloneBatch.failed.slice(),
      label: logic.cloneProgressLabel(cloneBatch),
    }),
    brandProfiles: logic.BRAND_PROFILES,
    perfPresets: logic.PERF_PRESETS,
    windowSizes: logic.WINDOW_SIZES,
    pcRamMB: Math.round(os.totalmem() / (1024 * 1024)),
    sync: {
      active: sync.active,
      masterId: sync.masterId,
      followerIds: sync.followerIds.filter((id) => running.has(id)),
      lastAction: sync.lastAction,
      savedMasterId: sync.savedMasterId,
      savedFollowerIds: sync.savedFollowerIds,
    },
    instances: instances.map((i) => {
      const r = running.get(i.id);
      return Object.assign({}, i, {
        status: r ? (r.ready ? 'running' : 'starting') : 'stopped',
        port: r ? r.port : null,
      });
    }),
  };
}

// ---------- logging to UI ----------
let mainWindow = null;
const LOG_FILE = () => path.join(P.root, 'msrplay.log');
function sendLog(line, kind) {
  // v3: no Log panel on dashboard (user: no need to see it). Internal
  // log file only, openable from সাহায্য for diagnostics when sharing/support.
  try {
    ensureDirs();
    const f = LOG_FILE();
    try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.old'); } catch (_) {}
    fs.appendFileSync(f, new Date().toISOString() + ' [' + (kind || 'info') + '] ' + String(line) + '\n', 'utf8');
  } catch (_) {}
}
function sendProgress(label, percent) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('msr:progress', { label, percent });
  }
}
function pushState() {
  const st = publicState();
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('msr:state', st);
  }
}

// ---------- process helpers ----------
function run(cmd, args, opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    const isBat = /\.bat$/i.test(cmd);
    const proc = isBat
      ? spawn('cmd.exe', ['/d', '/s', '/c', logic.batCommandLine(cmd, args)], {
          env: childEnv(), windowsHide: true, windowsVerbatimArguments: true,
        })
      : spawn(cmd, args, { env: childEnv(), windowsHide: true });
    let out = '';
    let lastPct = -1;
    let lastStage = '';
    const onData = (buf) => {
      const text = buf.toString();
      out += text;
      if (!o.stream) return;
      for (const part of logic.stripAnsi(text).split(/[\r\n]+/)) {
        const line = part.trim();
        if (!line) continue;
        const prog = logic.parseSdkProgress(line);
        if (prog) {
          if (prog.percent !== lastPct || prog.label !== lastStage) {
            lastPct = prog.percent; lastStage = prog.label;
            sendProgress(prog.label, prog.percent);
          }
          continue;
        }
        if (logic.isProgressSpam(line)) continue;
        sendLog(line, /warning|failed|error/i.test(line) ? 'error' : 'info');
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    if (o.stdin) { proc.stdin.write(o.stdin); }
    proc.stdin.end();
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0 || o.allowFail) resolve({ code, out });
      else reject(new Error(cmd.split(/[\\/]/).pop() + ' ব্যর্থ হয়েছে (code ' + code + ')\n' +
        logic.cleanLogLines(out).slice(-6).join('\n')));
    });
  });
}

function downloadFile(url, dest, label) {
  return new Promise((resolve, reject) => {
    const get = (u, redirects) => {
      https.get(u, { headers: { 'User-Agent': 'MSRPlay/3.0' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          if (redirects > 8) return reject(new Error('Download redirect বেশি হয়ে গেছে'));
          return get(res.headers.location, redirects + 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(label + ' download ব্যর্থ (HTTP ' + res.statusCode + ')'));
        }
        const total = Number(res.headers['content-length'] || 0);
        let done = 0;
        let lastPct = -1;
        const tmp = dest + '.part';
        const file = fs.createWriteStream(tmp);
        res.on('data', (chunk) => {
          done += chunk.length;
          if (total) {
            const pct = Math.floor((done / total) * 100);
            if (pct !== lastPct) {
              lastPct = pct;
              sendProgress(label + ' — ' + logic.formatBytes(done) + ' / ' + logic.formatBytes(total), pct);
            }
          }
        });
        res.pipe(file);
        file.on('finish', () => file.close(() => { fs.renameSync(tmp, dest); resolve(dest); }));
        file.on('error', reject);
        res.on('error', reject);
        res.on('aborted', () => reject(new Error(label + ' download মাঝপথে বন্ধ হয়ে গেছে')));
      }).on('error', reject);
    };
    get(url, 0);
  });
}

async function expandZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Expand-Archive -LiteralPath '" + zipPath.replace(/'/g, "''") + "' -DestinationPath '" + destDir.replace(/'/g, "''") + "' -Force"]);
}

// Move the single top-level folder inside `fromDir` into `toDir` (contents).
function moveSingleChildInto(fromDir, toDir) {
  const entries = fs.readdirSync(fromDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const src = entries.length === 1 ? path.join(fromDir, entries[0].name) : fromDir;
  fs.mkdirSync(toDir, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    const to = path.join(toDir, name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(from, to);
  }
}

// ---------- engine setup ----------

// Download/install with auto-retry: connection drops are common, and both
// our zip downloads and sdkmanager resume/skip whatever already finished.
function retryStep(label, fn) {
  return logic.withRetry(fn, {
    attempts: 3,
    delayMs: 4000,
    onRetry: (err, next, total) => {
      sendLog(label + ' মাঝপথে বন্ধ হয়ে গেছে। আবার চেষ্টা করছি (' + next + '/' + total + ') — যা download হয়েছে তা আবার হবে না।');
      sendProgress(label + ' — আবার চেষ্টা হচ্ছে (' + next + '/' + total + ')', null);
    },
  });
}

async function installSdkPackages(packages, isDone, label) {
  await run(P.sdkManager, ['--sdk_root=' + P.sdk, '--licenses'], { stdin: 'y\n'.repeat(30), allowFail: true });
  await retryStep(label, async () => {
    const r = await run(P.sdkManager, ['--sdk_root=' + P.sdk].concat(packages),
      { stdin: 'y\n'.repeat(30), stream: true, allowFail: true });
    // sdkmanager can exit 0 even when a package download failed
    // ("Warning: Failed to download package!") — trust the files, not the code.
    if (!isDone()) {
      throw new Error(logic.isDownloadFailure(r.out)
        ? 'Download মাঝপথে বন্ধ হয়ে গেছে।'
        : label + ' সম্পূর্ণ হয়নি (code ' + r.code + ')।');
    }
  });
}

async function setupEngine() {
  if (setupInProgress) throw new Error('Setup ইতিমধ্যে চলছে, একটু অপেক্ষা করো বন্ধু।');
  // Bundled engine already complete: never download anything.
  if (engineStatus().installed) {
    setupFailed = false;
    sendLog('Android 16 তৈরি আছে বন্ধু — download লাগবে না। "+ নতুন Phone" চাপো।', 'ok');
    pushState();
    return publicState();
  }
  setupInProgress = true;
  setupFailed = false;
  pushState();
  try {
    ensureDirs();
    const st = engineStatus();

    if (!st.parts.jre) {
      const zip = path.join(P.downloads, 'jre21.zip');
      if (!fs.existsSync(zip)) {
        sendLog('Java runtime download হচ্ছে (Adoptium Temurin 21)…');
        await retryStep('Java runtime download', () => downloadFile(JRE_URL, zip, 'Java runtime download'));
      } else sendLog('Java runtime আগেই download করা আছে, ব্যবহার করছি।');
      sendLog('Java runtime extract হচ্ছে…');
      const tmp = path.join(P.downloads, 'jre-extract');
      fs.rmSync(tmp, { recursive: true, force: true });
      await expandZip(zip, tmp);
      moveSingleChildInto(tmp, P.jre);
      fs.rmSync(tmp, { recursive: true, force: true });
      if (!fs.existsSync(P.javaExe)) throw new Error('Java runtime ঠিকমতো বসেনি। আবার Setup চাপো।');
      sendLog('Java runtime তৈরি।', 'ok');
    } else sendLog('Java runtime আগেই আছে।', 'ok');

    if (!st.parts.cmdline) {
      const zip = path.join(P.downloads, 'cmdline-tools.zip');
      if (!fs.existsSync(zip)) {
        sendLog('Android tools download হচ্ছে (Google official)…');
        await retryStep('Android tools download', () => downloadFile(CMDLINE_URL, zip, 'Android tools download'));
      } else sendLog('Android tools আগেই download করা আছে, ব্যবহার করছি।');
      sendLog('Android tools extract হচ্ছে…');
      const tmp = path.join(P.downloads, 'cmdline-extract');
      fs.rmSync(tmp, { recursive: true, force: true });
      await expandZip(zip, tmp);
      moveSingleChildInto(tmp, path.join(P.sdk, 'cmdline-tools', 'latest'));
      fs.rmSync(tmp, { recursive: true, force: true });
      if (!fs.existsSync(P.sdkManager)) throw new Error('Android tools ঠিকমতো বসেনি। আবার Setup চাপো।');
      sendLog('Android tools তৈরি।', 'ok');
    } else sendLog('Android tools আগেই আছে।', 'ok');

    // Extract may have finished while Setup was running: re-check before
    // any big download so a complete bundled engine is never re-downloaded.
    if (engineStatus().installed) {
      setupFailed = false;
      sendProgress('Setup সম্পূর্ণ', 100);
      sendLog('Android 16 তৈরি আছে বন্ধু — download লাগবে না। "+ নতুন Phone" চাপো।', 'ok');
      return publicState();
    }
    sendLog('Android engine + Android 16 phone system download হচ্ছে। এটা বড় download (প্রায় 2–3 GB), সময় লাগতে পারে — internet চালু রাখো।');
    sendProgress('Android engine download হচ্ছে', null);
    await installSdkPackages(SDK_PACKAGES, () => engineStatus().installed, 'Android engine download');
    sendProgress('Setup সম্পূর্ণ', 100);
    sendLog('Setup সম্পূর্ণ! Android 16 তৈরি। এখন "নতুন Phone তৈরি করো" চাপো — RAM, CPU, storage, screen, Android version সব নিজে বেছে নিতে পারবে।', 'ok');
    return publicState();
  } catch (err) {
    setupFailed = true;
    sendLog('Setup সমস্যা: ' + err.message, 'error');
    throw new Error('Download মাঝপথে বন্ধ হয়ে গেছে। Internet ঠিক আছে কিনা দেখে আবার চেষ্টা করো — যা download হয়েছে তা আবার হবে না।');
  } finally {
    setupInProgress = false;
    pushState();
  }
}

// ---------- instance operations ----------
function writeConfig(inst) {
  const cfgPath = path.join(P.avdHome, inst.id + '.avd', 'config.ini');
  const current = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : '';
  const overrides = Object.assign({}, logic.configOverrides(inst.settings), {
    // Relative to the SDK root: survives the MSRPlay folder being moved.
    'image.sysdir.1': 'system-images\\android-' + inst.settings.android + '\\' + logic.imageTag(inst.settings.brandMode) + '\\x86_64\\',
    'tag.id': logic.imageTag(inst.settings.brandMode),
    'tag.display': inst.settings.brandMode === 'brand' ? 'Google APIs' : 'Google Play',
  });
  fs.writeFileSync(cfgPath, logic.applyConfigOverrides(current, overrides), 'utf8');
}

async function ensureImage(api, mode) {
  if (imageInstalled(api, mode)) return;
  sendLog(logic.androidLabel(api) + (mode === 'brand' ? ' Brand Mode system' : '') + ' এই computer-এ এখনো নামেনি — download হচ্ছে (প্রায় 1–2 GB)…');
  await installSdkPackages(['platforms;android-' + api, logic.systemImagePackage(api, mode)],
    () => imageInstalled(api, mode), logic.androidLabel(api) + ' download');
  sendLog(logic.androidLabel(api) + ' download সম্পূর্ণ।', 'ok');
  pushState();
}

async function createAvd(name, settings, forcedId) {
  if (!fs.existsSync(P.avdManager)) {
    throw new Error('Engine file পাওয়া যাচ্ছে না বন্ধু। MSRPlay folder-টা পুরোটা একসাথে রাখো, শুধু exe আলাদা কোরো না।');
  }
  await ensureImage(settings.android, settings.brandMode);
  const id = forcedId || logic.avdIdFromName(name, instances.map((i) => i.id));
  sendLog('Phone তৈরি হচ্ছে: ' + name + ' (' + logic.androidLabel(settings.android) + ') …');
  const devices = ['pixel_7', 'pixel_6', 'pixel'] // avdmanager base profile; brand identity via config.ini.filter((d, i, a) => a.indexOf(d) === i);
  let lastErr = null;
  for (const device of devices) {
    try {
      await run(P.avdManager, ['create', 'avd', '-n', id, '-k', logic.systemImagePackage(settings.android, settings.brandMode), '-d', device, '--force'],
        { stdin: 'no\n', stream: true });
      lastErr = null;
      break;
    } catch (e) { lastErr = e; sendLog(device + ' model profile চলল না, অন্য profile চেষ্টা করছি…'); }
  }
  if (lastErr) throw lastErr;
  const inst = { id, name, settings, createdAt: new Date().toISOString() };
  writeConfig(inst);
  fs.writeFileSync(path.join(P.avdHome, id + '.ini'), logic.avdPointerIni(id, P.avdHome, settings.android), 'utf8');
  return inst;
}

async function createInstance(input) {
  return withGenerating(() => createInstanceInner(input));
}
async function createInstanceInner(input) {
  if (!engineStatus().installed) throw new Error('Engine পাওয়া যাচ্ছে না বন্ধু। MSRPlay folder-টা পুরোটা একসাথে রাখো, শুধু exe আলাদা কোরো না।');
  const name = logic.sanitizeDisplayName(input && input.name) || 'MSR Phone ' + (instances.length + 1);
  const settings = logic.validateSettings(input || {});
  for (const w of logic.ramWarnings(settings.ram, 0, Math.round(os.totalmem() / (1024 * 1024)))) sendLog(w, 'warn');
  const inst = await createAvd(name, settings);
  instances.push(inst);
  saveInstances();
  sendLog('Phone তৈরি হয়ে গেছে: ' + name + ' (' + logic.androidLabel(settings.android) + ', RAM ' + (settings.ram / 1024) + ' GB) — এখন Start চাপলেই mobile চালু হবে।', 'ok');
  pushState();
  return publicState();
}

// Android version update: mode 'copy' = new phone on new version (old untouched),
// mode 'reset' = same phone recreated on new version (data/app reset).
async function updateAndroid(id, api, mode) {
  return withGenerating(() => updateAndroidInner(id, api, mode));
}
async function updateAndroidInner(id, api, mode) {
  const inst = findInstance(id);
  const targetApi = Number(api);
  if (!logic.ANDROID_VERSIONS.some((v) => v.api === targetApi)) throw new Error('এই Android version পাওয়া যাচ্ছে না।');
  if (targetApi === inst.settings.android && mode === 'reset') throw new Error(inst.name + ' ইতিমধ্যে ' + logic.androidLabel(targetApi) + '-এ আছে বন্ধু।');
  if (mode === 'copy') {
    const name = logic.sanitizeDisplayName(inst.name + ' ' + logic.androidLabel(targetApi));
    const settings = logic.validateSettings(Object.assign({}, inst.settings, { android: targetApi }));
    const copy = await createAvd(name, settings);
    instances.push(copy);
    saveInstances();
    sendLog(name + ' তৈরি (' + logic.androidLabel(targetApi) + ')। পুরনো ' + inst.name + ' আগের মতোই আছে, কোনো data মুছেনি।', 'ok');
    pushState();
    return publicState();
  }
  // reset mode
  if (cloneBatch.active && cloneBatch.sourceId === id) throw new Error('এই phone থেকে clone চলছে বন্ধু — শেষ হলে delete করো।');
  if (running.has(id) || stopping.has(id)) await stopInstance(id, { wait: true });
  await new Promise((res) => setTimeout(res, 300));
  sendLog(inst.name + ' ' + logic.androidLabel(targetApi) + '-এ update হচ্ছে — data/app reset হবে…');
  fs.rmSync(path.join(P.avdHome, id + '.avd'), { recursive: true, force: true });
  fs.rmSync(path.join(P.avdHome, id + '.ini'), { force: true });
  const settings = logic.validateSettings(Object.assign({}, inst.settings, { android: targetApi }));
  const recreated = await createAvd(inst.name, settings, id);
  recreated.createdAt = inst.createdAt;
  instances[instances.indexOf(inst)] = recreated;
  saveInstances();
  sendLog(inst.name + ' এখন ' + logic.androidLabel(targetApi) + '! Start চেপে নতুন করে setup করো।', 'ok');
  pushState();
  return publicState();
}

function findInstance(id) {
  const inst = instances.find((i) => i.id === id);
  if (!inst) throw new Error('এই phone-টা পাওয়া যাচ্ছে না।');
  return inst;
}

async function waitBoot(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'getprop', 'sys.boot_completed'], { allowFail: true });
    if (r.out.trim() === '1') return true;
    await new Promise((res) => setTimeout(res, 3000));
  }
  return false;
}


// Short Bengali preflight: never surface raw Windows path errors to user.
// Booted before? userdata image with real size = data exists, never shrink.
function userdataExists(inst) {
  const dir = path.join(P.avdHome, inst.id + '.avd');
  for (const f of ['userdata.img', 'userdata-qemu.img']) {
    try { if (fs.statSync(path.join(dir, f)).size > 1024 * 1024) return true; } catch (_) {}
  }
  return false;
}
function freeDiskMB(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Math.floor((Number(st.bavail) * Number(st.bsize)) / (1024 * 1024));
  } catch (_) { return 0; }
}
function preflightPhone(inst) {
  if (!fs.existsSync(P.emulatorExe) || !fs.existsSync(P.adbExe)) {
    throw new Error('Engine file পাওয়া যাচ্ছে না বন্ধু। MSRPlay folder-টা পুরোটা একসাথে রাখো, শুধু exe আলাদা কোরো না।');
  }
  if (!imageInstalled(inst.settings.android, inst.settings.brandMode)) {
    throw new Error(logic.androidLabel(inst.settings.android) + ' এই computer-এ নেই। Phone-টা আবার তৈরি করো, বা Android 16 বেছে নাও।');
  }
  const avdDir = path.join(P.avdHome, inst.id + '.avd');
  if (!fs.existsSync(path.join(avdDir, 'config.ini')) || !fs.existsSync(path.join(P.avdHome, inst.id + '.ini'))) {
    throw new Error('এই phone-এর file পাওয়া যাচ্ছে না বন্ধু। Phone-টা delete করে আবার তৈরি করো।');
  }
  // v4.7 disk preflight: shrink never-booted oversized phones to 4 GB,
  // then check free space BEFORE emulator FATALs with raw English.
  const hasData = userdataExists(inst);
  if (!hasData && inst.settings.storage > logic.DEFAULT_STORAGE_MB) {
    inst.settings = Object.assign({}, inst.settings, { storage: logic.DEFAULT_STORAGE_MB });
    try { saveInstances(); } catch (_) {}
    sendLog('[storage] ' + inst.name + ' storage 4 GB করা হয়েছে — বড় storage-এ জায়গা ধরত না বন্ধু।');
  }
  const disk = logic.diskPreflight({
    storageMB: inst.settings.storage, userdataExists: hasData, freeMB: freeDiskMB(P.avdHome),
  });
  if (!disk.ok) throw new Error(disk.message);
}

async function startInstance(id) {
  const inst = findInstance(id);
  if (running.has(id)) throw new Error(inst.name + ' ইতিমধ্যে চলছে।');
  if (cloneBatch.active && cloneBatch.sourceId === id) {
    throw new Error(inst.name + ' থেকে clone হচ্ছে বন্ধু — শেষ হলে Start করো। বাকি phone চালাতে পারো।');
  }
  if (stopping.has(id)) await stopping.get(id).stopPromise.catch(() => {});
  preflightPhone(inst);
  const runningRam = Array.from(running.keys()).reduce((sum, rid) => {
    const ri = instances.find((i) => i.id === rid);
    return sum + (ri ? ri.settings.ram : 0);
  }, 0) + inst.settings.ram;
  for (const w of logic.ramWarnings(inst.settings.ram, runningRam, Math.round(os.totalmem() / (1024 * 1024)))) sendLog(w, 'warn');
  try { writeConfig(inst); } catch (_) {} // repair sysdir if folder moved
  // Window size: rewrite window.scale in emulator-user.ini right before
  // Start (emulator overwrites this file on close, and hand-dragging the
  // window can stretch it long/thin). -scale flag in launchArgs matches.
  try {
    const userIni = path.join(P.avdHome, id + '.avd', 'emulator-user.ini');
    const existing = fs.existsSync(userIni) ? fs.readFileSync(userIni, 'utf8') : '';
    fs.writeFileSync(userIni, logic.emulatorUserIni(existing, logic.windowScale(inst.settings)), 'utf8');
  } catch (_) {}
  const port = logic.assignPort(
    Array.from(running.values()).concat(Array.from(stopping.values())).map((r) => r.port));
  sendLog(inst.name + ' চালু হচ্ছে… প্রথমবার একটু বেশি সময় লাগতে পারে।');
  const coldBoot = logic.needsColdBootForNumber(inst);
  if (coldBoot) sendLog('[sim] ' + inst.name + ' number About-এ বসাতে একবার cold boot হচ্ছে (snapshot-এ পুরনো number থাকে), একটু বেশি সময় লাগবে।');
  const proc = spawn(P.emulatorExe, logic.launchArgs(inst.settings, id, port, { coldBoot }), {
    env: childEnv(), windowsHide: false, detached: false,
  });
  const entry = { proc, port, ready: false };
  running.set(id, entry);
  createStrip(id);
  pushState();
  scheduleArrange(5000); // tile windows once the new phone window appears
  const onEmuData = (b) => {
    for (const l of logic.cleanLogLines(b.toString())) {
      sendLog('[emulator] ' + l);
      if (logic.isAccelError(l) && !accelNeeded) {
        accelNeeded = true;
        sendLog('Phone চালু হয়নি বন্ধু — computer-এ hardware acceleration (WHPX) চালু নেই। নিচের "Acceleration ঠিক করো" button চাপো, আমি নিজে ঠিক করে দেবো।', 'error');
        pushState();
        refreshAccelStatus(false).then(() => {
          for (const cl of String(accelStatus.raw || '').split(/\r?\n/)) {
            if (cl.trim()) sendLog('[accel-check] ' + cl.trim(), 'error');
          }
        }).catch(() => {});
      }
    }
  };
  proc.stdout.on('data', onEmuData);
  proc.stderr.on('data', onEmuData);
  proc.on('error', (err) => {
    sendLog(inst.name + ' চালু করা যায়নি বন্ধু। MSRPlay folder-টা পুরোটা একসাথে আছে কিনা দেখো। (' + (err.code || err.message) + ')', 'error');
    running.delete(id); pushState();
  });
  proc.on('close', (code) => {
    if (running.get(id) === entry) {
      running.delete(id);
      closeStrip(id); // phone window closed -> app flips to বন্ধ instantly
      if (sync.active && sync.masterId === id) {
        stopSyncInternal();
        sendLog('Master phone বন্ধ হয়ে গেছে, তাই Sync Control বন্ধ করা হয়েছে।', 'error');
      }
      sendLog(inst.name + ' বন্ধ হয়েছে' + (code ? ' (code ' + code + ')' : '') + '।');
      pushState();
      scheduleArrange(1200); // re-tile remaining phones
    }
  });
  waitBoot(port, 5 * 60 * 1000).then((ok) => {
    if (running.get(id) === entry) {
      entry.ready = ok;
      if (ok) {
        // Show chosen brand/model as Android device name (About top line).
        // ro.product.* itself is locked on Play Store images — honest limit.
        const prof = logic.brandProfile(inst.settings.device);
        run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'settings', 'put', 'global', 'device_name', logic.deviceNameArg(prof)], { allowFail: true }).catch(() => {});
        sendLog(inst.name + ' তৈরি! (' + prof.brand + ' ' + prof.model + ') ' +
          (inst.settings.brandMode === 'brand' ? 'Brand Mode: Play Store নেই, APK Install করো।' : 'Play Store থেকে app নামাও বা APK Install করো।'), 'ok');
        scheduleArrange(800);
        (async () => {
          for (const cmd of logic.mobileDataAdbCommands(!!inst.settings.mobileData)) {
            await run(P.adbExe, ['-s', 'emulator-' + port].concat(cmd), { allowFail: true });
          }
          if (inst.settings.phoneNumber) {
            const want = logic.emulatorPhoneNumber(inst.settings.phoneNumber);
            let got = '';
            for (const svc of ['telephony.registry', 'phone']) {
              const tel = await run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'dumpsys', svc], { allowFail: true });
              got = logic.parseLine1Number(tel.out);
              if (got) break;
            }
            if (logic.line1Matches(want, got)) {
              inst.appliedPhoneNumber = want; saveInstances();
              sendLog('[sim] ' + inst.name + ' number About-এ বসেছে: ' + logic.formatPhoneNumber(inst.settings.phoneNumber), 'ok');
            } else if (!coldBoot) {
              // Snapshot kept old modem number: restart cold once, automatically.
              inst.appliedPhoneNumber = ''; saveInstances();
              sendLog('[sim] ' + inst.name + ' About-এ পুরনো number আছে (' + (got || 'খালি') + '), তোমার number বসাতে phone একবার restart হচ্ছে বন্ধু।', 'warn');
              await stopInstance(id, { fast: true }).catch(() => {});
              setTimeout(() => { startInstance(id).catch(() => {}); }, 1500);
              return;
            } else {
              sendLog('[sim] ' + inst.name + ' number About-এ এখনো দেখাচ্ছে না (ভিতরে: ' + (got || 'খালি') + ')। Settings > About > SIM status-এ দেখো বন্ধু।', 'warn');
            }
          }
          if (inst.settings.preset === 'six') {
            for (const cmd of logic.lightModeAdbCommands()) {
              await run(P.adbExe, ['-s', 'emulator-' + port].concat(cmd), { allowFail: true });
            }
          }
          if (inst.settings.brandMode === 'brand') await applyBrandIdentity(inst, port);
          await applyBrandWallpaper(inst, port);
          if (inst.settings.brandMode === 'brand') {
            await run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'settings', 'put', 'global', 'device_name', logic.deviceNameArg(prof)], { allowFail: true });
          }
        })().catch(() => {});
      }
      else sendLog(inst.name + ' চালু হতে দেরি হচ্ছে। Virtualization (VT-x/AMD-V) BIOS-এ ON আছে কিনা check করো।', 'error');
      pushState();
    }
  });
  return publicState();
}



// ---------- floating side strip (LD-style, full phone height) ----------
// Google toolbar cannot be modified, so MSRPlay overlays its own strip
// exactly over the toolbar region: full emulator-window height, flush to
// the right edge, buttons scale with phone height. Control lives here,
// not on dashboard/card (user's spec).
const stripWindows = new Map(); // id -> BrowserWindow
let watchProc = null;
let watchRestarts = 0;
const watchSeenLogged = new Set();
function createStrip(id) {
  if (process.platform !== 'win32' || stripWindows.has(id)) return;
  try {
    const win = new BrowserWindow({
      width: 56, height: 800, x: -2000, y: 0, show: false,
      frame: false, transparent: false, backgroundColor: '#f8f9fa', alwaysOnTop: true, skipTaskbar: true,
      resizable: false, movable: false, focusable: true,
      title: 'MSRPlay Control',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(path.join(__dirname, 'renderer', 'strip.html'), { query: { id } })
      .then(() => { stripDiag = { ok: true, error: '', attached: stripWindows.size }; sendLog('[strip] side bar তৈরি: ' + id); pushState(); })
      .catch((err) => {
        stripDiag = { ok: false, error: String(err && err.message || err), attached: stripWindows.size };
        sendLog('[strip] side bar load হয়নি (' + id + '): ' + stripDiag.error, 'error'); pushState();
      });
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      stripDiag = { ok: false, error: desc + ' (' + code + ')', attached: stripWindows.size };
      sendLog('[strip] side bar load fail (' + id + '): ' + stripDiag.error, 'error'); pushState();
    });
    win.on('closed', () => stripWindows.delete(id));
    // Attach robustness: if anything nudges the bar off the phone edge,
    // snap straight back to the last watcher rect.
    win.on('move', () => {
      if (win._msrRect && !win.isDestroyed()) {
        const c = win.getBounds(); const r = win._msrRect;
        if (Math.abs(c.x-r.x)>2||Math.abs(c.y-r.y)>2) win.setBounds(r);
      }
    });
    stripWindows.set(id, win);
    ensureWindowWatcher();
  } catch (err) {
    stripDiag = { ok: false, error: String(err && err.message || err), attached: stripWindows.size };
    sendLog('[strip] side bar তৈরি হয়নি (' + id + '): ' + stripDiag.error, 'error');
    pushState();
  }
}
function closeStrip(id) {
  const w = stripWindows.get(id);
  if (w && !w.isDestroyed()) w.close();
  stripWindows.delete(id);
}
function ensureWindowWatcher() {
  if (watchProc || process.platform !== 'win32') return;
  try {
    ensureDirs();
    const psFile = path.join(P.root, 'window-watch.ps1');
    fs.writeFileSync(psFile, logic.windowWatchPsScript(), 'utf8');
    watchProc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile],
      { env: childEnv(), windowsHide: true });
    let buffer = '';
    let seen = new Set();
    if (watchProc.stderr) watchProc.stderr.on('data', (d) => {
      for (const l of String(d).split(/\r?\n/)) if (l.trim()) sendLog('[strip] watcher error: ' + l.trim(), 'error');
    });
    const missedTicks = new Map(); // id -> consecutive watcher misses
    watchProc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (t === 'MSR_WATCH_READY') { sendLog('[strip] window watcher চালু হয়েছে'); continue; }
        if (t.startsWith('MSR_WATCH_ERROR')) { sendLog('[strip] ' + t, 'error'); continue; }
        if (t === 'MSR_TICK') {
          // A missed tick must not hide a running phone's strip — during
          // generation the watcher can miss under disk/CPU load. Hide only
          // after 3 consecutive misses while nothing is generating.
          for (const [id, w] of stripWindows) {
            if (seen.has(id)) { missedTicks.set(id, 0); continue; }
            const missed = (missedTicks.get(id) || 0) + 1;
            missedTicks.set(id, missed);
            if (!w.isDestroyed() && w.isVisible() &&
                logic.stripHideDecision({ missedTicks: missed, generating: isGenerating() })) w.hide();
          }
          seen = new Set();
          continue;
        }
        if (!t.startsWith('{')) continue;
        let info; try { info = JSON.parse(t); } catch (_) { continue; }
        const parsed = logic.parseEmulatorTitle(info.title);
        if (!parsed) continue;
        const id = parsed.id;
        if (!watchSeenLogged.has(id)) { watchSeenLogged.add(id); sendLog('[strip] phone window পাওয়া গেছে: ' + info.title); }
        // v3.3: phone already running when app opened (or started outside
        // this manager session) — adopt it and attach the side bar now,
        // not only on Start.
        if (!running.has(id) && !stopping.has(id) && instances.some((i) => i.id === id)) {
          running.set(id, { proc: null, port: parsed.port, ready: true, adopted: true });
          sendLog('[strip] চলমান phone পাওয়া গেছে, side bar লাগানো হচ্ছে: ' + id);
          createStrip(id);
          pushState();
        }
        const w = stripWindows.get(id);
        if (!w || w.isDestroyed()) continue;
        if (info.minimized || info.x < -10000 || info.width < 100) { w.hide(); continue; }
        seen.add(id);
        w._msrEmuRect = info;
        // v4.2: strip only while a phone/strip is foreground. Another
        // app/tab in front -> hide instantly, never float over it.
        if (!logic.stripVisibility({ fgTitle: info.fgTitle, minimized: info.minimized })) {
          if (w._msrFgKey !== info.fgTitle) { w._msrFgKey = info.fgTitle; sendLog('[strip] ' + id + ' bar লুকানো, সামনে আছে: ' + (info.fgTitle || '(খালি)')); }
          if (w.isVisible()) w.hide();
          continue;
        }
        // v4.5: exact toolbar rect from watcher (physical px); convert
        // to DIP for Electron so 125%/150% display scaling cannot leave
        // a gap or white sliver. Dark bar covers white toolbar exactly.
        const tb = info.tbw ? { x: info.tbx, y: info.tby, width: info.tbw, height: info.tbh } : null;
        let scale = 1;
        try { scale = screen.getDisplayNearestPoint({ x: Math.round(info.x / 1), y: Math.round(info.y / 1) }).scaleFactor || 1; } catch (_) {}
        // getDisplayNearestPoint takes DIP; physical/scale approx is
        // close enough to pick the right display on multi-monitor.
        try {
          const d0 = screen.getPrimaryDisplay();
          scale = d0.scaleFactor || 1;
          const dipPt = { x: Math.round(info.x / scale), y: Math.round(info.y / scale) };
          scale = screen.getDisplayNearestPoint(dipPt).scaleFactor || scale;
        } catch (_) {}
        const phys = w._msrExpanded ? logic.stripExpandedRect(info, tb) : logic.stripRect(info, tb);
        const rect = logic.physicalToDipRect(phys, scale);
        const diagKey = [info.x, info.y, info.width, info.height, tb ? tb.x + ',' + tb.width : 'notb', scale].join('|');
        if (w._msrDiagKey !== diagKey) {
          w._msrDiagKey = diagKey;
          sendLog('[strip] ' + id + ' phone=' + info.x + ',' + info.y + ' ' + info.width + 'x' + info.height +
            (tb ? ' toolbar=' + tb.x + ',' + tb.y + ' ' + tb.width + 'x' + tb.height + ' cls=' + (info.tbcls || '')
                : ' toolbar=NOT-FOUND fallback') +
            ' scale=' + scale + ' bar=' + rect.x + ',' + rect.y + ' ' + rect.width + 'x' + rect.height);
        }
        w._msrRect = rect;
        const cur = w.getBounds();
        if (Math.abs(cur.x-rect.x)>1||Math.abs(cur.y-rect.y)>1||Math.abs(cur.width-rect.width)>1||Math.abs(cur.height-rect.height)>1) w.setBounds(rect);
        if (!w.isVisible()) w.showInactive();
        try { w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); } catch (_) {}
        w.webContents.send('msr:stripScale', { scale: logic.stripScale(rect.height), barWidth: w._msrExpanded ? logic.physicalToDipRect(logic.stripRect(info, tb), scale).width : rect.width });
      }
    });
    watchProc.on('close', (code) => {
      watchProc = null;
      if (!quitting && (stripWindows.size || running.size) && watchRestarts < 20) {
        watchRestarts += 1;
        sendLog('[strip] window watcher আবার চালু করা হচ্ছে (' + watchRestarts + ')…', 'error');
        setTimeout(() => { if (!quitting) ensureWindowWatcher(); }, 800);
        return;
      }
      if (stripWindows.size) {
        stripDiag = { ok: false, error: 'window watcher বন্ধ হয়ে গেছে (code ' + code + ')', attached: stripWindows.size };
        sendLog('[strip] ' + stripDiag.error, 'error'); pushState();
      }
    });
    watchProc.on('error', (err) => {
      watchProc = null;
      stripDiag = { ok: false, error: 'window watcher চালু হয়নি: ' + (err && err.message || err), attached: stripWindows.size };
      sendLog('[strip] ' + stripDiag.error, 'error'); pushState();
    });
  } catch (err) {
    watchProc = null;
    stripDiag = { ok: false, error: 'window watcher তৈরি হয়নি: ' + (err && err.message || err), attached: stripWindows.size };
    try { sendLog('[strip] ' + stripDiag.error, 'error'); } catch (_) {}
  }
}
async function phoneKey(id, keycode) {
  const entry = running.get(id);
  if (!entry) throw new Error('Phone চলছে না বন্ধু।');
  const allowed = { 3: 'Home', 4: 'Back', 24: 'Volume+', 25: 'Volume-', 26: 'Power', 27: 'Camera', 187: 'Recents' };
  if (!allowed[keycode]) throw new Error('এই button চলবে না।');
  await run(P.adbExe, ['-s', 'emulator-' + entry.port, 'shell', 'input', 'keyevent', String(keycode)], { allowFail: true });
  return publicState();
}
// White-toolbar functions now inside our dark bar (v4.2): rotate, zoom,
// screenshot, settings — same jobs Google's buttons did.
async function phoneAction(id, action) {
  const entry = running.get(id);
  if (!entry) throw new Error('Phone চলছে না বন্ধু।');
  const serial = 'emulator-' + entry.port;
  if (action === 'rotate') {
    await run(P.adbExe, ['-s', serial, 'emu', 'rotate'], { allowFail: true });
  } else if (action === 'screenshot') {
    const name = 'MSRPlay-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    await run(P.adbExe, ['-s', serial, 'shell', 'screencap', '-p', '/sdcard/Pictures/' + name], { allowFail: true });
    sendLog('Screenshot phone-এর Pictures folder-এ রাখা হয়েছে: ' + name, 'ok');
  } else if (action === 'settings') {
    await run(P.adbExe, ['-s', serial, 'shell', 'am', 'start', '-a', 'android.settings.SETTINGS'], { allowFail: true });
  } else if (action === 'zoom') {
    const w = stripWindows.get(id);
    const r = w && w._msrEmuRect;
    if (r && process.platform === 'win32') {
      const big = !w._msrZoomed; w._msrZoomed = big;
      const factor = big ? 1.35 : 1 / 1.35;
      const win = [{ title: 'Android Emulator - ' + id + ':' + entry.port,
        x: r.x, y: r.y, width: Math.round(r.width * factor), height: Math.round(r.height * factor) }];
      ensureDirs();
      const psFile = path.join(P.root, 'arrange.ps1');
      fs.writeFileSync(psFile, logic.arrangePsScript(win), 'utf8');
      await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], { allowFail: true });
    }
  } else {
    throw new Error('এই button চলবে না।');
  }
  return publicState();
}

// ---------- auto-arrange grid (LDPlayer-like tiling) ----------
let arrangeTimer = null;
async function arrangeWindows(reason) {
  // Generating/cloning must never move or hide running phones: auto
  // arrange is deferred; only the user's grid-icon press arranges then.
  if (!logic.autoArrangeAllowed(isGenerating(), reason)) return publicState();
  if (process.platform !== 'win32') return publicState();
  const list = instances.filter((i) => running.has(i.id));
  if (!list.length) { if (reason === 'manual') sendLog('সাজানোর মতো চলমান phone নেই বন্ধু। আগে phone Start করো।'); return publicState(); }
  let workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  let scaleFactor = 1;
  try { const d = screen.getPrimaryDisplay(); workArea = d.workArea; scaleFactor = d.scaleFactor || 1; } catch (_) {}
  // SetWindowPos wants PHYSICAL pixels; workArea is DIP. At 125% scaling
  // unconverted cells left big gaps / phones did not fill the row.
  workArea = { x: Math.round(workArea.x * scaleFactor), y: Math.round(workArea.y * scaleFactor),
    width: Math.round(workArea.width * scaleFactor), height: Math.round(workArea.height * scaleFactor) };
  const aspects = list.map((i) => i.settings.width / i.settings.height);
  const layout = logic.gridLayout(list.length, workArea, aspects);
  // Cell includes the side bar (toolbar area right of phone window),
  // so phone window = cell width minus bar width: bars never overlap
  // the next phone or fall off screen.
  const windows = list.map((inst, idx) => Object.assign(
    { title: 'Android Emulator - ' + inst.id + ':' + running.get(inst.id).port, id: inst.id },
    layout.cells[idx], { width: layout.phoneW }));
  try {
    ensureDirs();
    const psFile = path.join(P.root, 'arrange.ps1');
    fs.writeFileSync(psFile, logic.arrangePsScript(windows), 'utf8');
    const r = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], { allowFail: true });
    const m = String(r.out).match(/MSR_ARRANGED (\d+)\/(\d+)/);
    if (reason === 'manual') {
      sendLog(m && Number(m[1]) > 0
        ? 'Phone গুলো সাজানো হয়েছে (' + m[1] + 'টা) — ' + layout.cols + 'টা করে এক লাইনে।'
        : 'Phone window এখনো খুঁজে পাওয়া যায়নি বন্ধু। একটু পরে আবার "সাজাও" চাপো।', m && Number(m[1]) > 0 ? 'ok' : 'error');
    }
  } catch (_) {}
  return publicState();
}
function scheduleArrange(delayMs) {
  if (isGenerating()) return; // defer: running phones stay exactly as-is
  if (arrangeTimer) clearTimeout(arrangeTimer);
  arrangeTimer = setTimeout(() => { arrangeWindows('auto').catch(() => {}); }, delayMs || 4000);
}

// ---------- brand identity (Brand About Mode) + wallpaper ----------
const zlib = require('zlib');
function crc32(buf) {
  let table = crc32._t;
  if (!table) { table = crc32._t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function brandWallpaperPng(brand) {
  const W = 720; const H = 1280; const [r0, g0, b0] = logic.brandColor(brand);
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const t = y / H; const off = y * (1 + W * 3); raw[off] = 0;
    const r = Math.round(r0 * (1 - t * 0.55)); const g = Math.round(g0 * (1 - t * 0.55)); const b = Math.round(b0 * (1 - t * 0.35) + 30 * t);
    for (let x = 0; x < W; x++) { const o = off + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
// MSR Emulator logo wallpaper: permanent default on every new phone.
// Customize: ... menu -> Wallpaper bodlao (image pick). Master phone-er
// wallpaper Sync start-e follower-der kacheo jabe, ar master-e bodlale
// connect thaka follower-rao pabe.
function defaultWallpaperFile() { return path.join(__dirname, 'wallpaper-portrait.jpg'); }
function phoneWallpaperFile(inst) {
  if (inst.wallpaperPath && fs.existsSync(inst.wallpaperPath)) return inst.wallpaperPath;
  return defaultWallpaperFile();
}
async function applyWallpaperFile(inst, port, file) {
  const serial = 'emulator-' + port;
  const ext = path.extname(file).toLowerCase() === '.png' ? '.png' : '.jpg';
  const remote = '/data/local/tmp/msr-wallpaper' + ext;
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  sendLog('[wallpaper] ' + inst.name + ' logo wallpaper বসাচ্ছি (' + size + ' bytes)…');
  await waitBoot(port, 2 * 60 * 1000);
  // v5.3: helper APK diye wallpaper (dex app_process Killed hoto)
  let okApk = false;
  if (await ensureHelperApk(port)) {
    const sdRemote = '/sdcard/msr-wallpaper' + ext;
    await run(P.adbExe, ['-s', serial, 'shell', 'rm', '-f', '/sdcard/msr-wallpaper-done.txt'], { allowFail: true });
    const p2 = await run(P.adbExe, ['-s', serial, 'push', file, sdRemote], { allowFail: true });
    sendLog('[wallpaper] helper APK push: ' + String(p2.out || '').trim().split('\n').pop());
    const am = await run(P.adbExe, ['-s', serial, 'shell', 'am', 'start', '-n', 'com.msrplay.helper/.HelperActivity', '--es', 'mode', 'wallpaper', '--es', 'path', sdRemote], { allowFail: true });
    sendLog('[wallpaper] helper APK start: ' + String(am.out || '').trim().replace(/\s+/g, ' ').slice(-160));
    for (let i = 0; i < 15 && !okApk; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      const cat = await run(P.adbExe, ['-s', serial, 'shell', 'cat', '/sdcard/msr-wallpaper-done.txt'], { allowFail: true });
      if (/MSR_WALLPAPER_OK/.test(cat.out || '')) okApk = true;
      else if (/MSR_WALLPAPER_FAIL/.test(cat.out || '')) { sendLog('[wallpaper] helper APK: ' + String(cat.out).trim().slice(-160), 'error'); break; }
    }
    sendLog('[wallpaper] helper APK result: ' + (okApk ? 'OK' : 'FAIL'));
  }
  if (okApk) {
    const marker = path.join(P.avdHome, inst.id + '.avd', '.msr-wallpaper');
    try { fs.writeFileSync(marker, 'msr-logo-v5:' + file, 'utf8'); } catch (_) {}
    sendLog('[wallpaper] ' + inst.name + ' MSR logo wallpaper বসে গেছে ✅', 'ok');
    return true;
  }
  const push = await run(P.adbExe, ['-s', serial, 'push', file, remote], { allowFail: true });
  sendLog('[wallpaper] push: ' + String(push.out || '').trim().split('\n').pop());
  const wp = await run(P.adbExe, ['-s', serial, 'shell', 'cmd', 'wallpaper', 'set', '-f', remote], { allowFail: true });
  const wpOut = String(wp.out || '').trim();
  sendLog('[wallpaper] cmd wallpaper: ' + (wpOut || '(কোনো লেখা নেই)'));
  let ok = !/unknown|not found|error|fail|exception|no shell/i.test(wpOut);
  if (!ok) {
    // WallpaperManager helper dex (works on Play Store image, no root):
    // app_process runs our tiny Java main inside Android.
    const dex = path.join(__dirname, 'msr-wallpaper-helper.dex');
    if (fs.existsSync(dex)) {
      await run(P.adbExe, ['-s', serial, 'push', dex, '/data/local/tmp/msr-wallpaper-helper.dex'], { allowFail: true });
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        const hr = await run(P.adbExe, ['-s', serial, 'shell',
          'CLASSPATH=/data/local/tmp/msr-wallpaper-helper.dex app_process /system/bin com.msr.WallpaperMain ' + remote],
          { allowFail: true });
        sendLog('[wallpaper] helper try ' + attempt + ': ' + (String(hr.out || '').trim().replace(/\s+/g, ' ').slice(-160) || '(no output)'));
        ok = /MSR_WALLPAPER_OK/.test(hr.out || '');
        if (!ok) await new Promise((res) => setTimeout(res, 3000));
      }
    }
  }
  if (!ok) {
    // Android 9: cmd wallpaper নেই। Root copy into wallpaper data,
    // system owner + lockscreen copy, then restart zygote so the
    // launcher reloads it. Verify by size before writing the marker —
    // a silent failure must retry next boot, never skip forever.
    await run(P.adbExe, ['-s', serial, 'root'], { allowFail: true });
    await new Promise((res) => setTimeout(res, 2500));
    await run(P.adbExe, ['-s', serial, 'wait-for-device'], { allowFail: true });
    const cp = await run(P.adbExe, ['-s', serial, 'shell',
      'mkdir -p /data/system/users/0 && cp ' + remote + ' /data/system/users/0/wallpaper && cp ' + remote + ' /data/system/users/0/wallpaper_lock && chown 1000:1000 /data/system/users/0/wallpaper /data/system/users/0/wallpaper_lock && chmod 600 /data/system/users/0/wallpaper /data/system/users/0/wallpaper_lock && rm -f /data/system/users/0/wallpaper_info.xml && stat -c %s /data/system/users/0/wallpaper'],
      { allowFail: true });
    const got = parseInt(String(cp.out || '').trim().split('\n').pop(), 10);
    sendLog('[wallpaper] root copy size: ' + (Number.isFinite(got) ? got : '(পাওয়া যায়নি)') + ' / ' + size);
    ok = Number.isFinite(got) && got === size;
    if (ok) {
      await run(P.adbExe, ['-s', serial, 'shell', 'setprop ctl.restart zygote'], { allowFail: true });
      await waitBoot(port, 2 * 60 * 1000);
    }
  }
  if (ok) {
    const marker = path.join(P.avdHome, inst.id + '.avd', '.msr-wallpaper');
    try { fs.writeFileSync(marker, 'msr-logo-v5:' + file, 'utf8'); } catch (_) {}
    sendLog('[wallpaper] ' + inst.name + ' MSR logo wallpaper বসে গেছে ✅', 'ok');
  } else {
    sendLog('[wallpaper] ' + inst.name + ' wallpaper বসেনি বন্ধু — পরের Start-এ আবার চেষ্টা হবে। Log-এর [wallpaper] লাইনগুলোর screenshot দিও।', 'error');
  }
  return ok;
}
async function applyBrandWallpaper(inst, port) {
  const marker = path.join(P.avdHome, inst.id + '.avd', '.msr-wallpaper');
  const file = phoneWallpaperFile(inst);
  try {
    if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'msr-logo-v5:' + file) return;
  } catch (_) {}
  try { await applyWallpaperFile(inst, port, file); } catch (_) {}
}
async function setWallpaper(id) {
  const inst = findInstance(id);
  const entry = running.get(id);
  if (!entry) throw new Error('Wallpaper বদলাতে আগে ' + inst.name + ' Start করো বন্ধু।');
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'Wallpaper ছবি বেছে নাও',
    filters: [{ name: 'ছবি', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (picked.canceled || !picked.filePaths.length) return publicState();
  const dir = path.join(P.root, 'wallpapers'); fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, inst.id + path.extname(picked.filePaths[0]).toLowerCase());
  fs.copyFileSync(picked.filePaths[0], dest);
  inst.wallpaperPath = dest; saveInstances();
  await applyWallpaperFile(inst, entry.port, dest);
  sendLog(inst.name + '-এর wallpaper বদলে গেছে ✅', 'ok');
  // Master -> followers wallpaper sync
  if (sync.active && sync.masterId === id) {
    for (const fid of sync.followerIds) {
      const f = instances.find((i) => i.id === fid); const fe = running.get(fid);
      if (f && fe) { f.wallpaperPath = dest; await applyWallpaperFile(f, fe.port, dest).catch(() => {}); }
    }
    saveInstances();
    sendLog('Wallpaper connect থাকা সব phone-এও গেছে ✅', 'ok');
  }
  pushState();
  return publicState();
}
// Brand mode: root + remount + build.prop identity edit + reboot, then
// verify ro.product.model. Reapplied check on every Start (cheap getprop;
// full edit+reboot only when model does not match yet).
async function applyBrandIdentity(inst, port) {
  const prof = logic.brandProfile(inst.settings.device);
  const serial = 'emulator-' + port;
  const cur = await run(P.adbExe, ['-s', serial, 'shell', 'getprop', 'ro.product.model'], { allowFail: true });
  if (cur.out.trim() === prof.model) {
    sendLog('About-এ ' + prof.brand + ' ' + prof.model + ' দেখাচ্ছে ✅', 'ok');
    return;
  }
  sendLog('Brand About Mode: About-এ ' + prof.brand + ' ' + prof.model + ' বসাচ্ছি, phone একবার restart হবে…');
  await run(P.adbExe, ['-s', serial, 'root'], { allowFail: true });
  await new Promise((res) => setTimeout(res, 3000));
  await run(P.adbExe, ['-s', serial, 'wait-for-device'], { allowFail: true });
  await run(P.adbExe, ['-s', serial, 'remount'], { allowFail: true });
  const script = logic.brandPropShellScript(prof);
  const r = await run(P.adbExe, ['-s', serial, 'shell', script], { allowFail: true });
  if (!/MSR_BRAND_DONE/.test(r.out)) {
    sendLog('Brand নাম বসানো যায়নি বন্ধু — About-এ আগের নামই থাকতে পারে।', 'error');
    return;
  }
  await run(P.adbExe, ['-s', serial, 'reboot'], { allowFail: true });
  const ok = await waitBoot(port, 4 * 60 * 1000);
  if (!ok) { sendLog('Phone restart-এর পর চালু হতে দেরি হচ্ছে বন্ধু।', 'error'); return; }
  const after = await run(P.adbExe, ['-s', serial, 'shell', 'getprop', 'ro.product.model'], { allowFail: true });
  if (after.out.trim() === prof.model) sendLog('হয়ে গেছে! About-এ এখন ' + prof.brand + ' ' + prof.model + ' ✅ (Play Store থাকবে না, APK install চলবে)', 'ok');
  else sendLog('About-এ এখনো "' + after.out.trim() + '" দেখাচ্ছে বন্ধু — এই Android version-এ brand নাম পুরোপুরি বদলানো গেল না।', 'error');
}

// ---------- hardware acceleration fix (WHPX) ----------
// Google deprecated AEHD (sunset 2026-12-31, removed from SDK repository);
// the current Windows path is Windows Hypervisor Platform (WHPX).
async function checkAcceleration() {
  const checkExe = path.join(P.sdk, 'emulator', 'emulator-check.exe');
  const found = fs.existsSync(checkExe) || fs.existsSync(P.emulatorExe);
  try {
    const r = fs.existsSync(checkExe)
      ? await run(checkExe, ['accel'], { allowFail: true })
      : await run(P.emulatorExe, ['-accel-check'], { allowFail: true });
    return Object.assign({ found }, logic.parseAccelCheck(r.out));
  } catch (e) { return { found, usable: false, provider: null, raw: String(e.message || e) }; }
}

// Live acceleration status for the UI (main screen card + সাহায্য dialog).
async function refreshAccelStatus(logIt) {
  const st = await checkAcceleration();
  if (!st.found) { accelStatus = { checked: false, usable: null, provider: null, raw: '' }; pushState(); return accelStatus; }
  accelStatus = { checked: true, usable: !!st.usable, provider: st.provider, raw: st.raw || '' };
  accelNeeded = !st.usable;
  if (logIt) {
    sendLog(logic.accelVerdict(accelStatus).label + (st.usable
      ? ' — phone Start করলেই screen আসবে।'
      : ' — phone screen আসবে না। "Acceleration ঠিক করো" button চাপো বন্ধু।'),
      st.usable ? 'ok' : 'error');
  }
  pushState();
  return accelStatus;
}

async function fixAcceleration() {
  if (accelFixInProgress) throw new Error('Acceleration ঠিক করা চলছে, একটু অপেক্ষা করো বন্ধু।');
  accelFixInProgress = true; pushState();
  try {
    sendLog('Acceleration check করছি…');
    let st = await checkAcceleration();
    accelStatus = { checked: true, usable: !!st.usable, provider: st.provider, raw: st.raw || '' };
    if (st.usable) {
      accelNeeded = false;
      sendLog('Acceleration ঠিক আছে (' + (st.provider || 'hypervisor') + ')। এখন phone Start করো বন্ধু।', 'ok');
      return publicState();
    }
    sendLog('Windows Hypervisor Platform (WHPX) চালু করছি। একটা permission window আসবে — "Yes" চাপো বন্ধু।');
    const script = logic.accelFixPsScript().replace(/'/g, "''");
    const ps = "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-Command','" + script + "'";
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { allowFail: true, stream: true });
    st = await checkAcceleration();
    accelStatus = { checked: true, usable: !!st.usable, provider: st.provider, raw: st.raw || '' };
    if (st.usable) {
      accelNeeded = false;
      sendLog('Acceleration চালু হয়ে গেছে (' + (st.provider || 'WHPX') + ')! এখন phone Start করো বন্ধু।', 'ok');
      return publicState();
    }
    // Feature enabled but hypervisor loads only after reboot (usual case),
    // or BIOS virtualization is off.
    sendLog('WHPX চালু করা হয়েছে, কিন্তু computer Restart না করলে phone চালু হবে না।', 'error');
    throw new Error('এবার computer Restart করো বন্ধু, তারপর MSRPlay খুলে phone Start করো। Restart-এর পরও না চললে BIOS-এ Virtualization (VT-x/AMD-V) ON করো — Task Manager → Performance → CPU-তে "Virtualization: Enabled" দেখা উচিত।');
  } finally {
    accelFixInProgress = false; pushState();
  }
}

// Instant Stop: card flips to বন্ধ + green Start immediately (running map
// entry removed + state pushed before any waiting). Kill runs behind:
// adb emu kill first (clean console kill, userdata persists), ~1.5s grace,
// then force-kill the process tree. Internal callers that must wait for
// files to unlock (delete/update) pass { wait: true }.
async function stopInstance(id, opts) {
  const inst = findInstance(id);
  const entry = running.get(id);
  if (!entry) {
    if (stopping.has(id) && opts && opts.wait) await stopping.get(id).stopPromise.catch(() => {});
    return publicState();
  }
  running.delete(id);
  closeStrip(id);
  if (sync.active && sync.masterId === id) {
    stopSyncInternal();
    sendLog('Master phone বন্ধ হয়ে গেছে, তাই Sync Control বন্ধ করা হয়েছে।', 'error');
  }
  sendLog(inst.name + ' বন্ধ করা হচ্ছে…');
  pushState(); // UI flips NOW, kill continues in background
  scheduleArrange(1200);
  entry.stopPromise = (async () => {
    try {
      await Promise.race([
        run(P.adbExe, ['-s', 'emulator-' + entry.port, 'emu', 'kill'], { allowFail: true }),
        new Promise((res) => setTimeout(res, 1500)),
      ]);
      const exited = !entry.proc ? true : await Promise.race([
        new Promise((res) => entry.proc.once('close', () => res(true))),
        new Promise((res) => setTimeout(() => res(false), 800)),
      ]);
      if (!exited && entry.proc && entry.proc.exitCode === null) {
        // Force kill after emu kill is normal emulator practice;
        // userdata/app data persists on disk either way.
        if (process.platform === 'win32' && entry.proc.pid) {
          await run('taskkill.exe', ['/F', '/T', '/PID', String(entry.proc.pid)], { allowFail: true }).catch(() => {});
        } else {
          try { entry.proc.kill('SIGKILL'); } catch (_) {}
        }
        await Promise.race([
          new Promise((res) => entry.proc.once('close', res)),
          new Promise((res) => setTimeout(res, 3000)),
        ]);
      }
    } catch (_) {
    } finally {
      stopping.delete(id);
      sendLog(inst.name + ' বন্ধ হয়েছে।');
      pushState();
    }
  })();
  stopping.set(id, entry);
  if (opts && opts.wait) await entry.stopPromise.catch(() => {});
  return publicState();
}

// ---------- batch clone (background, dashboard stays usable) ----------
async function cloneOne(inst, plan) {
  const src = path.join(P.avdHome, inst.id + '.avd');
  const dst = path.join(P.avdHome, plan.id + '.avd');
  try {
    // Async copy: main process (and therefore every other phone button)
    // stays responsive while gigabytes copy.
    await fs.promises.cp(src, dst, { recursive: true });
    for (const f of await fs.promises.readdir(dst)) {
      if (f.endsWith('.lock')) await fs.promises.rm(path.join(dst, f), { recursive: true, force: true });
    }
    await fs.promises.rm(path.join(dst, 'snapshots'), { recursive: true, force: true });
    await fs.promises.writeFile(path.join(P.avdHome, plan.id + '.ini'),
      logic.avdPointerIni(plan.id, P.avdHome, inst.settings.android), 'utf8');
    const copy = { id: plan.id, name: plan.name, settings: Object.assign({}, inst.settings), createdAt: new Date().toISOString() };
    writeConfig(copy);
    instances.push(copy);
    saveInstances();
    return copy;
  } catch (err) {
    // Clean the half-copied folder so no broken phone is left behind.
    await fs.promises.rm(dst, { recursive: true, force: true }).catch(() => {});
    await fs.promises.rm(path.join(P.avdHome, plan.id + '.ini'), { force: true }).catch(() => {});
    throw err;
  }
}

async function runCloneBatch(inst, plans) {
  for (const plan of plans) {
    if (cloneBatch.cancelled) break;
    cloneBatch.currentName = plan.name;
    pushState();
    sendLog(plan.name + ' তৈরি হচ্ছে (clone ' + (cloneBatch.done + cloneBatch.failed.length + 1) + '/' + cloneBatch.total + ')…');
    try {
      await cloneOne(inst, plan);
      cloneBatch.done += 1;
      sendLog(plan.name + ' তৈরি।', 'ok');
    } catch (err) {
      cloneBatch.failed.push(plan.name);
      sendLog(plan.name + ' clone হয়নি: ' + err.message + ' — বাকিগুলো চলছে।', 'error');
    }
    cloneBatch.currentName = '';
    pushState(); // each finished clone appears as its own card at once
  }
  cloneBatch.active = false;
  cloneBatch.currentName = '';
  sendLog(logic.cloneProgressLabel(cloneBatch), cloneBatch.failed.length ? 'error' : 'ok');
  pushState();
}

// Returns immediately; cloning continues in the background.
async function startCloneBatch(id, count) {
  const inst = findInstance(id);
  if (running.has(id) || stopping.has(id)) throw new Error('Clone করার আগে phone-টা বন্ধ করো বন্ধু।');
  if (cloneBatch.active) throw new Error('আগের clone এখনো চলছে বন্ধু — শেষ হলে আবার Clone করো। বাকি phone চালাতে পারো।');
  const total = logic.clampCloneCount(count);
  const plans = logic.clonePlan(inst.name, total,
    instances.map((i) => i.name), instances.map((i) => i.id));
  const warn = logic.cloneGuardrail(total, inst.settings.ram,
    Math.round(os.totalmem() / (1024 * 1024)), inst.settings.storage);
  if (warn) sendLog('সাবধান: ' + warn, 'warn');
  cloneBatch = { active: true, sourceId: id, sourceName: inst.name, total, done: 0, failed: [], cancelled: false, currentName: '' };
  sendLog(inst.name + ' থেকে ' + total + 'টা clone background-এ তৈরি হচ্ছে — বাকি phone গুলো চালাতে পারো বন্ধু।');
  pushState();
  runCloneBatch(inst, plans).catch((err) => {
    cloneBatch.active = false;
    sendLog('Clone সমস্যা: ' + err.message, 'error');
    pushState();
  });
  return publicState();
}

async function cancelCloneBatch() {
  if (cloneBatch.active) {
    cloneBatch.cancelled = true;
    sendLog('Clone বাতিল করা হচ্ছে — যেটা তৈরি হচ্ছে সেটা শেষ হলেই থামবে, তৈরি হওয়াগুলো থাকবে।', 'warn');
    pushState();
  }
  return publicState();
}

async function deleteInstance(id) {
  const inst = findInstance(id);
  if (cloneBatch.active && cloneBatch.sourceId === id) throw new Error('এই phone থেকে clone চলছে বন্ধু — শেষ হলে delete করো।');
  if (running.has(id) || stopping.has(id)) await stopInstance(id, { wait: true });
  await new Promise((res) => setTimeout(res, 300));
  fs.rmSync(path.join(P.avdHome, id + '.avd'), { recursive: true, force: true });
  fs.rmSync(path.join(P.avdHome, id + '.ini'), { force: true });
  instances = instances.filter((i) => i.id !== id);
  saveInstances();
  sendLog(inst.name + ' delete হয়ে গেছে।', 'ok');
  pushState();
  return publicState();
}

async function updateInstance(id, input) {
  return withGenerating(() => updateInstanceInner(id, input));
}
async function updateInstanceInner(id, input) {
  const inst = findInstance(id);
  if (cloneBatch.active && cloneBatch.sourceId === id) throw new Error('এই phone থেকে clone চলছে বন্ধু — শেষ হলে Setting বদলাও।');
  if (running.has(id)) throw new Error('Setting বদলানোর আগে phone-টা বন্ধ করো বন্ধু।');
  // v3.4: existing phone keeps its mode/data — Setting shows brand only.
  const merged = Object.assign({}, input || {}, { android: inst.settings.android, brandMode: inst.settings.brandMode || 'play' });
  const newSettings = logic.validateSettings(merged);
  if (newSettings.brandMode !== (inst.settings.brandMode || 'play')) {
    sendLog(inst.name + ' ' + (newSettings.brandMode === 'brand' ? 'Brand About Mode' : 'Play Store Mode') +
      '-এ যাচ্ছে — phone নতুন করে তৈরি হবে, data/app reset হবে…');
    await ensureImage(newSettings.android, newSettings.brandMode);
    fs.rmSync(path.join(P.avdHome, id + '.avd'), { recursive: true, force: true });
    fs.rmSync(path.join(P.avdHome, id + '.ini'), { force: true });
    const recreated = await createAvd(inst.name, newSettings, id);
    recreated.createdAt = inst.createdAt;
    instances[instances.indexOf(inst)] = recreated;
    saveInstances();
    sendLog(inst.name + ' এখন ' + (newSettings.brandMode === 'brand' ? 'Brand About Mode (About-এ brand model, Play Store নেই)' : 'Play Store Mode') + '। Start করো বন্ধু।', 'ok');
    pushState();
    return publicState();
  }
  inst.settings = newSettings;
  for (const w of logic.ramWarnings(inst.settings.ram, 0, Math.round(os.totalmem() / (1024 * 1024)))) sendLog(w, 'warn');
  const newName = logic.sanitizeDisplayName(input && input.name);
  if (newName) inst.name = newName;
  writeConfig(inst);
  saveInstances();
  sendLog(inst.name + '-এর setting save হয়েছে। পরের Start-এ নতুন setting চলবে।', 'ok');
  pushState();
  return publicState();
}

async function installApk(id) {
  const inst = findInstance(id);
  const entry = running.get(id);
  if (!entry) throw new Error('APK install করতে আগে ' + inst.name + ' Start করো বন্ধু।');
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'APK file বেছে নাও',
    filters: [{ name: 'Android APK', extensions: ['apk'] }],
    properties: ['openFile'],
  });
  if (picked.canceled || !picked.filePaths[0]) return publicState();
  const apk = picked.filePaths[0];
  sendLog('APK install হচ্ছে: ' + path.basename(apk) + ' → ' + inst.name);
  if (!entry.ready) {
    sendLog('Phone পুরোপুরি চালু হওয়ার অপেক্ষা করছি…');
    const ok = await waitBoot(entry.port, 3 * 60 * 1000);
    if (!ok) throw new Error('Phone এখনো তৈরি হয়নি। একটু পরে আবার APK Install চাপো।');
    entry.ready = true; pushState();
  }
  const r = await run(P.adbExe, ['-s', 'emulator-' + entry.port, 'install', '-r', apk], { stream: true, allowFail: true });
  if (/Success/i.test(r.out)) sendLog('APK install সফল! Phone-এর ভিতরে app-টা খুলে দেখো।', 'ok');
  else throw new Error('APK install হয়নি। উপরের log দেখো — ARM-only app হলে এই phone-এ চলবে না।');
  return publicState();
}

// ---------- Sync Control ----------
function runningTargets(masterId, followerIds) {
  const ids = [masterId].concat(followerIds || []).filter((id, i, a) => id && a.indexOf(id) === i);
  return ids.filter((id) => running.has(id)).map((id) => ({ inst: findInstance(id), entry: running.get(id) }));
}

async function injectGesture(gesture) {
  const label = gesture.kind === 'tap' ? 'Tap' : gesture.kind === 'longpress' ? 'Long press' : 'Swipe';
  sync.lastAction = label + ' — ' + new Date().toLocaleTimeString();
  const followers = sync.followerIds.filter((id) => running.has(id));
  await Promise.all(followers.map(async (id) => {
    const inst = instances.find((i) => i.id === id);
    if (!inst) return;
    const port = running.get(id).port;
    const a = syncLib.scalePoint({ x: gesture.x1, y: gesture.y1 }, inst.settings.width, inst.settings.height);
    const b = syncLib.scalePoint({ x: gesture.x2, y: gesture.y2 }, inst.settings.width, inst.settings.height);
    const args = gesture.kind === 'tap'
      ? ['-s', 'emulator-' + port, 'shell', 'input', 'tap', String(a.x), String(a.y)]
      : ['-s', 'emulator-' + port, 'shell', 'input', 'swipe', String(a.x), String(a.y), String(b.x), String(b.y), String(gesture.durationMs)];
    const r = await run(P.adbExe, args, { allowFail: true });
    sendLog('[sync] ' + label + ' norm(' + gesture.x1.toFixed(3) + ',' + gesture.y1.toFixed(3) +
      ') -> ' + inst.name + ' emulator-' + port + ' tap(' + a.x + ',' + a.y + ')' +
      (r.code ? ' FAILED code ' + r.code + ' ' + String(r.out).trim() : ' ok'));
  }));
  pushState();
}

function stopSyncInternal() {
  if (sync.proc) { try { sync.proc.kill(); } catch (_) {} sync.proc = null; }
  sync.active = false;
  sync.masterId = null;
  sync.followerIds = [];
}

async function startSync(masterId, followerIds) {
  const master = findInstance(masterId);
  if (!running.has(masterId)) throw new Error('Master phone আগে Start করো বন্ধু।');
  const followers = (followerIds || []).filter((id) => id !== masterId && running.has(id));
  if (!followers.length) throw new Error('কোন কোন phone master-এর সাথে connect হবে, অন্তত একটা tick দাও বন্ধু (phone গুলো Start করা থাকতে হবে)।');
  stopSyncInternal(); // starting twice never duplicates listeners
  saveSyncSelection(masterId, followers);
  const port = running.get(masterId).port;
  // Android 9 google_apis: shell may lack /dev/input permission.
  // adb root first (brand image allows it) so getevent can read touch.
  const rootR = await run(P.adbExe, ['-s', 'emulator-' + port, 'root'], { allowFail: true });
  sendLog('[sync] adb root: ' + (String(rootR.out || '').trim() || '(no output)'));
  await new Promise((res) => setTimeout(res, 2000));
  await run(P.adbExe, ['-s', 'emulator-' + port, 'wait-for-device'], { allowFail: true });
  const lp = await run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'getevent', '-lp'], { allowFail: true });
  const touch = syncLib.parseTouchDevice(lp.out);
  sendLog('[sync] master=' + master.name + ' serial=emulator-' + port +
    ' getevent -lp bytes=' + String(lp.out).length +
    (touch ? ' device=' + touch.device + ' X ' + touch.minX + '..' + touch.maxX + ' Y ' + touch.minY + '..' + touch.maxY : ' device=NOT FOUND'));
  if (/permission denied/i.test(lp.out)) {
    sendLog('[sync] getevent permission denied on this image: ' + logic.cleanLogLines(lp.out).slice(-3).join(' | '), 'error');
  }
  if (!touch) throw new Error('Master phone-এর touchscreen খুঁজে পাওয়া যায়নি। Phone পুরোপুরি চালু হওয়ার পর আবার Start Sync চাপো।');
  const proc = spawn(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'getevent', '-lt', touch.device],
    { env: childEnv(), windowsHide: true });
  sync.active = true;
  sync.masterId = masterId;
  sync.followerIds = followers;
  sync.proc = proc;
  sync.lastAction = 'Sync শুরু — ' + new Date().toLocaleTimeString();
  const reconstructor = new syncLib.GestureReconstructor(touch);
  let buffer = '';
  let rawCount = 0; let gestureCount = 0;
  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) {
        rawCount += 1;
        if (rawCount <= 5) sendLog('[sync-raw] ' + trimmed);
        if (rawCount === 50) sendLog('[sync] master touch event আসছে (50+) — capture ঠিক আছে');
      }
      const gesture = reconstructor.feedLine(trimmed);
      if (gesture) {
        gestureCount += 1;
        sendLog('[sync] gesture #' + gestureCount + ' ' + gesture.kind +
          ' (' + gesture.x1.toFixed(3) + ',' + gesture.y1.toFixed(3) + ') -> follower-দের পাঠাচ্ছি');
        injectGesture(gesture).catch(() => {});
      }
    }
  });
  proc.stderr.on('data', (chunk) => {
    for (const l of logic.cleanLogLines(chunk.toString())) {
      sendLog('[sync-getevent] ' + l, 'error');
      if (/permission denied/i.test(l)) {
        sendLog('Sync touch পড়া যাচ্ছে না বন্ধু — সাহায্য থেকে Sync Test চাপো, injection ঠিক আছে কিনা বোঝা যাবে।', 'error');
      }
    }
  });
  proc.on('error', (err) => { sendLog('Sync সমস্যা: ' + err.message, 'error'); stopSyncInternal(); pushState(); });
  proc.on('close', () => { if (sync.proc === proc) { stopSyncInternal(); pushState(); } });
  // Wallpaper sync: master-er wallpaper follower-der kacheo jabe
  const masterWp = phoneWallpaperFile(master);
  for (const fid of followers) {
    const f = instances.find((i) => i.id === fid); const fe = running.get(fid);
    if (f && fe) { if (master.wallpaperPath) f.wallpaperPath = master.wallpaperPath; applyWallpaperFile(f, fe.port, masterWp).catch(() => {}); }
  }
  if (master.wallpaperPath) saveInstances();
  const names = followers.map((id) => (instances.find((i) => i.id === id) || {}).name).join(', ');
  sendLog('Sync Control চালু! Master: ' + master.name + ' → Connect: ' + names + '। Master phone-এ tap/swipe/long-press যা করবে, বাকিগুলোতেও হবে।', 'ok');
  pushState();
  return publicState();
}

async function stopSync() {
  stopSyncInternal();
  sendLog('Sync Control বন্ধ করা হয়েছে।');
  pushState();
  return publicState();
}

// ---------- quit: close ALL background phones ----------
// user's spec: closing MSRPlay closes every running phone, no orphan
// emulator windows/processes left behind. Fast: emu kill all in parallel,
// brief grace, then taskkill /F /T each process tree. ~1s max total.
let quitting = false;
function spawnQuiet(cmd, args) {
  try {
    const p = spawn(cmd, args, { env: childEnv(), windowsHide: true, stdio: 'ignore' });
    p.on('error', () => {});
    return p;
  } catch (_) { return null; }
}
function waitMs(ms) { return new Promise((res) => setTimeout(res, ms)); }
async function killAllPhonesOnQuit() {
  const entries = [];
  for (const [id, e] of running) entries.push({ id, port: e.port, pid: e.proc && e.proc.pid, exited: !!(e.proc && e.proc.exitCode !== null) });
  for (const [id, e] of stopping) entries.push({ id, port: e.port, pid: e.proc && e.proc.pid, exited: !!(e.proc && e.proc.exitCode !== null) });
  const plan = logic.quitKillPlan(entries);
  running.clear();
  stopping.clear();
  // Clean console kill first (userdata persists), all phones at once.
  for (const t of plan) {
    if (t.port) spawnQuiet(P.adbExe, ['-s', 'emulator-' + t.port, 'emu', 'kill']);
  }
  await waitMs(450);
  // Force-kill whatever is still alive, whole process tree (qemu child too).
  for (const t of plan) {
    if (process.platform === 'win32' && t.pid) {
      spawnQuiet('taskkill.exe', ['/F', '/T', '/PID', String(t.pid)]);
    }
  }
  await waitMs(450);
  // v4 fallback: adopted phones have no proc handle and emu kill can
  // fail silently — kill every MSRPlay-engine emulator/qemu by path so
  // app close ALWAYS closes all phones. LDPlayer untouched (no MSRPlay
  // in its path).
  if (process.platform === 'win32') {
    try {
      ensureDirs();
      const psFile = path.join(P.root, 'quit-kill.ps1');
      fs.writeFileSync(psFile, logic.quitKillPsScript(), 'utf8');
      await Promise.race([
        run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], { allowFail: true }),
        waitMs(2500),
      ]);
    } catch (_) {}
  }
}
async function shutdownAndQuit() {
  if (quitting) return;
  quitting = true;
  try {
    stopSyncInternal(); // stop touch capture
    if (arrangeTimer) { clearTimeout(arrangeTimer); arrangeTimer = null; }
    if (watchProc) { try { watchProc.kill(); } catch (_) {} watchProc = null; }
    for (const id of Array.from(stripWindows.keys())) closeStrip(id);
    await Promise.race([killAllPhonesOnQuit(), waitMs(4000)]);
  } catch (_) {
  } finally {
    app.exit(0);
  }
}

// Diagnostic: tap center of every running follower (or all running phones
// except the first) to prove injection path works independent of capture.
async function syncTest() {
  const runningIds = instances.filter((i) => running.has(i.id)).map((i) => i.id);
  if (!runningIds.length) throw new Error('আগে অন্তত একটা phone Start করো বন্ধু।');
  const masterId = sync.masterId || sync.savedMasterId || runningIds[0];
  let targets = (sync.active ? sync.followerIds : sync.savedFollowerIds)
    .filter((id) => running.has(id) && id !== masterId);
  if (!targets.length) targets = runningIds.filter((id) => id !== masterId);
  if (!targets.length) targets = runningIds;
  for (const id of targets) {
    const inst = findInstance(id);
    const port = running.get(id).port;
    const x = Math.round(inst.settings.width / 2);
    const y = Math.round(inst.settings.height / 2);
    const r = await run(P.adbExe, ['-s', 'emulator-' + port, 'shell', 'input', 'tap', String(x), String(y)], { allowFail: true });
    sendLog('[sync-test] center tap -> ' + inst.name + ' emulator-' + port + ' (' + x + ',' + y + ')' +
      (r.code ? ' FAILED code ' + r.code : ' ok'), r.code ? 'error' : 'ok');
  }
  sendLog('Sync Test: ' + targets.length + 'টা phone-এর মাঝখানে tap পাঠানো হয়েছে। Screen-এ tap দেখলে injection ঠিক আছে।', 'ok');
  return publicState();
}
async function syncSave(masterId, followerIds) {
  saveSyncSelection(masterId, followerIds || []);
  return publicState();
}

async function syncKey(masterId, followerIds, keycode) {
  const allowed = { 4: 'Back', 3: 'Home', 187: 'Recents' };
  if (!allowed[keycode]) throw new Error('এই button sync করা যাবে না।');
  const targets = runningTargets(masterId, followerIds);
  if (!targets.length) throw new Error('আগে phone গুলো Start করো বন্ধু।');
  await Promise.all(targets.map(({ entry }) =>
    run(P.adbExe, ['-s', 'emulator-' + entry.port, 'shell', 'input', 'keyevent', String(keycode)], { allowFail: true })));
  sync.lastAction = allowed[keycode] + ' — ' + targets.length + 'টা phone-এ';
  sendLog(allowed[keycode] + ' চাপা হয়েছে ' + targets.length + 'টা phone-এ।', 'ok');
  pushState();
  return publicState();
}

async function syncText(masterId, followerIds, text) {
  const clean = String(text || '');
  if (!clean.trim()) throw new Error('আগে লেখাটা লেখো বন্ধু।');
  const targets = runningTargets(masterId, followerIds);
  if (!targets.length) throw new Error('আগে phone গুলো Start করো বন্ধু।');
  const escaped = syncLib.escapeInputText(clean);
  await Promise.all(targets.map(({ entry }) =>
    run(P.adbExe, ['-s', 'emulator-' + entry.port, 'shell', 'input', 'text', escaped], { allowFail: true })));
  sync.lastAction = 'লেখা পাঠানো — ' + targets.length + 'টা phone-এ';
  sendLog('লেখা পাঠানো হয়েছে ' + targets.length + 'টা phone-এ। (Phone-এ লেখার জায়গায় click করা থাকতে হবে।)', 'ok');
  pushState();
  return publicState();
}

async function syncLaunch(masterId, followerIds, pkg) {
  const clean = String(pkg || '').trim();
  if (!syncLib.isValidPackageName(clean)) throw new Error('Package name ঠিকমতো লেখো বন্ধু, যেমন: com.whatsapp');
  const targets = runningTargets(masterId, followerIds);
  if (!targets.length) throw new Error('আগে phone গুলো Start করো বন্ধু।');
  await Promise.all(targets.map(({ entry }) =>
    run(P.adbExe, ['-s', 'emulator-' + entry.port, 'shell', 'monkey', '-p', clean, '-c', 'android.intent.category.LAUNCHER', '1'], { allowFail: true })));
  sync.lastAction = clean + ' খোলা — ' + targets.length + 'টা phone-এ';
  sendLog(clean + ' খোলা হয়েছে ' + targets.length + 'টা phone-এ।', 'ok');
  pushState();
  return publicState();
}

async function syncInstallApk(masterId, followerIds) {
  const targets = runningTargets(masterId, followerIds);
  if (!targets.length) throw new Error('আগে phone গুলো Start করো বন্ধু।');
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'সব select করা phone-এ install করার APK বেছে নাও',
    filters: [{ name: 'Android APK', extensions: ['apk'] }],
    properties: ['openFile'],
  });
  if (picked.canceled || !picked.filePaths[0]) return publicState();
  const apk = picked.filePaths[0];
  for (const { inst, entry } of targets) {
    sendLog('APK install হচ্ছে: ' + path.basename(apk) + ' → ' + inst.name);
    if (!entry.ready) {
      const ok = await waitBoot(entry.port, 3 * 60 * 1000);
      if (!ok) { sendLog(inst.name + ' এখনো তৈরি হয়নি, বাদ দেওয়া হলো।', 'error'); continue; }
      entry.ready = true;
    }
    const r = await run(P.adbExe, ['-s', 'emulator-' + entry.port, 'install', '-r', apk], { stream: true, allowFail: true });
    if (/Success/i.test(r.out)) sendLog(inst.name + '-এ APK install সফল।', 'ok');
    else sendLog(inst.name + '-এ APK install হয়নি।', 'error');
  }
  sync.lastAction = 'APK install — ' + targets.length + 'টা phone-এ';
  pushState();
  return publicState();
}

// ---------- window / ipc ----------


// ---------- MSR Helper APK (v5.3) ----------
// app_process dex helper Android 9 Play Store image-e Killed hoy, tai
// chhoto signed helper APK install kore wallpaper + clipboard chalano hoy.
const helperReadyPorts = new Set();
async function ensureHelperApk(port) {
  if (helperReadyPorts.has(port)) return true;
  const serial = 'emulator-' + port;
  const apk = path.join(__dirname, 'msr-helper.apk');
  if (!fs.existsSync(apk)) { sendLog('[helper] msr-helper.apk pawa jayni', 'error'); return false; }
  const chk = await run(P.adbExe, ['-s', serial, 'shell', 'pm', 'path', 'com.msrplay.helper'], { allowFail: true });
  if (!/package:/.test(chk.out || '')) {
    const inst = await run(P.adbExe, ['-s', serial, 'install', '-r', '-g', apk], { allowFail: true });
    sendLog('[helper] APK install: ' + String(inst.out || '').trim().split('\n').pop());
    if (!/Success/i.test(inst.out || '')) return false;
  }
  await run(P.adbExe, ['-s', serial, 'shell', 'pm', 'grant', 'com.msrplay.helper', 'android.permission.READ_EXTERNAL_STORAGE'], { allowFail: true });
  await run(P.adbExe, ['-s', serial, 'shell', 'pm', 'grant', 'com.msrplay.helper', 'android.permission.WRITE_EXTERNAL_STORAGE'], { allowFail: true });
  const svc = await run(P.adbExe, ['-s', serial, 'shell', 'am', 'start-foreground-service', '-n', 'com.msrplay.helper/.HelperService'], { allowFail: true });
  sendLog('[helper] service: ' + String(svc.out || '').trim().replace(/\s+/g, ' ').slice(-140));
  helperReadyPorts.add(port);
  return true;
}
async function pasteToPhone(id) {
  const entry = running.get(id);
  if (!entry) throw new Error('Phone চলছে না বন্ধু।');
  const text = clipboard.readText() || '';
  if (!text) { sendLog('[paste] computer clipboard khali bondhu', 'error'); return publicState(); }
  const serial = 'emulator-' + entry.port;
  await ensureHelperApk(entry.port);
  // 1) Helper clipboard-e boshao, tarpor KEYCODE_PASTE (279)
  ensureDirs();
  const tmp = path.join(P.root, 'msr-clip-in.txt');
  fs.writeFileSync(tmp, logic.clipEncode(text), 'utf8');
  await run(P.adbExe, ['-s', serial, 'push', tmp, '/sdcard/msr-clip-in.txt'], { allowFail: true });
  await new Promise((res) => setTimeout(res, 1400));
  await run(P.adbExe, ['-s', serial, 'shell', 'input', 'keyevent', '279'], { allowFail: true });
  // 2) ASCII hole input text fallback hisebe log-e thakbe na; unicode/Bangla
  //    input text-e jay na bole helper clipboard-i main rasta.
  clipLastPushed = text;
  sendLog('[paste] computer theke phone-e paste pathano hoyeche (' + text.length + ' okkhor) — lekhar jaygay click thakle bosbe', 'ok');
  return publicState();
}

// ---------- clipboard sync PC <-> phone (v5.1) ----------
// Copy on PC, paste in phone (email sign-in) and back. Tiny dex helper
// runs ClipboardManager inside Android; Electron clipboard on PC side.
let clipLastPushed = '';
let clipTimer = null;
const clipHelperPushed = new Set();
let clipDiagLogged = false;
async function clipTick() {
  try {
    const ready = Array.from(running.values()).filter((e) => e.ready && e.port);
    if (!ready.length) return;
    for (const e of ready) await ensureHelperApk(e.port);
    const pcText = clipboard.readText() || '';
    if (logic.clipShouldPush(pcText, clipLastPushed)) {
      clipLastPushed = pcText;
      ensureDirs();
      const tmp = path.join(P.root, 'msr-clip-in.txt');
      fs.writeFileSync(tmp, logic.clipEncode(pcText), 'utf8');
      for (const e of ready) {
        const r = await run(P.adbExe, ['-s', 'emulator-' + e.port, 'push', tmp, '/sdcard/msr-clip-in.txt'], { allowFail: true });
        sendLog('[clipboard] PC থেকে phone-এ copy গেছে (' + pcText.length + ' অক্ষর) ' + (/pushed|1 file/i.test(r.out || '') ? 'OK' : 'FAIL: ' + String(r.out || '').trim().split('\n').pop()));
      }
      return;
    }
    for (const e of ready) {
      const r = await run(P.adbExe, ['-s', 'emulator-' + e.port, 'shell', 'cat', '/sdcard/msr-clip-out.txt'], { allowFail: true });
      const b64 = String(r.out || '').trim();
      if (!b64 || /No such file/i.test(b64)) { if (!clipDiagLogged) { clipDiagLogged = true; sendLog('[clipboard] helper service jawab: ' + (b64.slice(-120) || '(ekhono copy nai)')); } continue; }
      const phoneText = logic.clipDecode(b64.split(/\s+/).pop());
      if (logic.clipShouldPull(phoneText, pcText, clipLastPushed)) {
        clipLastPushed = phoneText;
        clipboard.writeText(phoneText);
        sendLog('[clipboard] phone থেকে PC-তে copy এসেছে (' + phoneText.length + ' অক্ষর)');
        break;
      }
    }
  } catch (err) { sendLog('[clipboard] ' + (err && err.message || err), 'error'); }
}
function startClipboardSync() {
  if (clipTimer) return;
  clipLastPushed = clipboard.readText() || '';
  clipTimer = setInterval(() => { clipTick().catch(() => {}); }, 1200);
  sendLog('[clipboard] copy-paste sync চালু: computer-এ copy করলে phone-এ paste হবে');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180, height: 780, minWidth: 920, minHeight: 620,
    title: 'MSRPlay',
    icon: path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // X button / Alt+F4 / taskbar close all land here: close every phone
  // first, then quit. (Strip windows would otherwise keep the app alive
  // and phones would keep running in the background.)
  // Manager on top = phone behind it: hide every bar instantly so it
  // never floats over the manager (watcher re-shows on phone focus).
  mainWindow.on('focus', () => {
    for (const w of stripWindows.values()) if (!w.isDestroyed() && w.isVisible()) w.hide();
    sendLog('[strip] manager সামনে, bar লুকানো হলো');
  });
  mainWindow.on('close', (event) => {
    if (!quitting) { event.preventDefault(); shutdownAndQuit(); }
  });
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try { return { ok: true, state: await fn(...args) }; }
    catch (err) { sendLog(err.message, 'error'); return { ok: false, error: err.message, state: publicState() }; }
  });
}

app.whenReady().then(() => {
  ensureDirs();
  loadInstances();
  loadSyncSelection();
  handle('msr:getState', async () => publicState());
  handle('msr:setup', setupEngine);
  handle('msr:create', createInstance);
  handle('msr:start', startInstance);
  handle('msr:fixAccel', fixAcceleration);
  handle('msr:stop', stopInstance);
  handle('msr:clone', (id) => startCloneBatch(id, 1));
  handle('msr:cloneBatch', startCloneBatch);
  handle('msr:cloneCancel', cancelCloneBatch);
  handle('msr:delete', deleteInstance);
  handle('msr:update', updateInstance);
  handle('msr:updateAndroid', updateAndroid);
  handle('msr:installApk', installApk);
  handle('msr:setWallpaper', setWallpaper);
  handle('msr:syncStart', startSync);
  handle('msr:syncStop', stopSync);
  handle('msr:syncSave', syncSave);
  handle('msr:syncTest', syncTest);
  handle('msr:syncKey', syncKey);
  handle('msr:syncText', syncText);
  handle('msr:syncLaunch', syncLaunch);
  handle('msr:syncInstallApk', syncInstallApk);
  handle('msr:arrange', async () => arrangeWindows('manual'));
  handle('msr:openData', async () => { await shell.openPath(P.root); return publicState(); });
  handle('msr:openLog', async () => { ensureDirs(); if (!fs.existsSync(LOG_FILE())) fs.writeFileSync(LOG_FILE(), '', 'utf8'); await shell.openPath(LOG_FILE()); return publicState(); });
  handle('msr:phoneKey', phoneKey);
  handle('msr:phoneAction', phoneAction);
  handle('msr:paste', pasteToPhone);
  ipcMain.on('msr:stripExpand', (event, expanded) => {
    const w = BrowserWindow.fromWebContents(event.sender);
    if (w) w._msrExpanded = !!expanded;
  });
  createWindow();
  startClipboardSync();
  // v3.3: attach side bars to phones already running before app opened.
  ensureWindowWatcher();
  // Show live Acceleration status as soon as the app opens.
  setTimeout(() => { refreshAccelStatus(true).catch(() => {}); }, 1200);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', (event) => {
  if (!quitting) { event.preventDefault(); shutdownAndQuit(); }
});

app.on('window-all-closed', () => {
  // Closing MSRPlay closes ALL background phones too (user's spec).
  if (process.platform !== 'darwin') shutdownAndQuit();
});
