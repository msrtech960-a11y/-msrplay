'use strict';
// v2: sdkmanager progress parsing, log cleaning, download auto-retry.
const assert = require('assert');
const L = require('../app/lib/logic');

let passed = 0;
function t(name, fn) { fn(); passed += 1; console.log('ok -', name); }

t('parseSdkProgress: emulator download 16% (William screenshot case)', () => {
  const p = L.parseSdkProgress('[====                ] 16% Downloading emulator-windows_x64-36.4.9.zip...');
  assert.strictEqual(p.percent, 16);
  assert.strictEqual(p.label, 'Android engine download হচ্ছে');
});

t('parseSdkProgress: system image + unzip stages', () => {
  assert.strictEqual(
    L.parseSdkProgress('[==========          ] 55% Downloading x86_64-36_r02.zip...').percent, 55);
  const u = L.parseSdkProgress('[==========          ] 100% Unzipping... android-36/google_apis_playstore/x86_64/');
  assert.strictEqual(u.percent, 100);
  assert.strictEqual(u.label, 'Phone-এর Android system বসানো হচ্ছে');
  const noPct = L.parseSdkProgress('Downloading platform-tools_r37-windows.zip...');
  assert.strictEqual(noPct.percent, null);
  assert.strictEqual(noPct.label, 'Phone connect-এর tool download হচ্ছে');
});

t('parseSdkProgress: normal lines are not progress', () => {
  assert.strictEqual(L.parseSdkProgress('Warning: Failed to download package!'), null);
  assert.strictEqual(L.parseSdkProgress('Phone তৈরি হচ্ছে: MSR Phone 1 (Android 16)'), null);
  assert.strictEqual(L.parseSdkProgress(''), null);
});

t('cleanLogLines strips \\r progress spam, keeps real lines', () => {
  const chunk = '[==  ] 5% Downloading emulator-windows_x64.zip...\r' +
    '[====] 16% Downloading emulator-windows_x64.zip...\r\n' +
    'Warning: Failed to download package!\r\n' +
    '[====] 16% Downloading emulator-windows_x64.zip...\r\n' +
    'done.\n';
  assert.deepStrictEqual(L.cleanLogLines(chunk),
    ['Warning: Failed to download package!', 'done.']);
});

t('isDownloadFailure detects mocked sdkmanager failure output', () => {
  assert.ok(L.isDownloadFailure('Downloading emulator-windows_x64\nWarning: Failed to download package!'));
  assert.ok(L.isDownloadFailure('java.net.UnknownHostException: dl.google.com'));
  assert.ok(!L.isDownloadFailure('Installing Android Emulator in C:\\sdk\\emulator\ndone.'));
});

t('quoteWinArg / batCommandLine handle spaces + semicolons', () => {
  assert.strictEqual(L.quoteWinArg('create'), 'create');
  assert.strictEqual(
    L.batCommandLine('D:\\MSRPlay v2\\engine\\sdk\\cmdline-tools\\latest\\bin\\avdmanager.bat',
      ['create', 'avd', '-n', 'MSR-Phone-1', '-k',
       'system-images;android-36;google_apis_playstore;x86_64', '-d', 'pixel_7', '--force']),
    '"D:\\MSRPlay v2\\engine\\sdk\\cmdline-tools\\latest\\bin\\avdmanager.bat" create avd -n MSR-Phone-1 -k ' +
    '"system-images;android-36;google_apis_playstore;x86_64" -d pixel_7 --force');
  assert.strictEqual(
    L.batCommandLine('C:\\sdk\\sdkmanager.bat', ['--sdk_root=D:\\MSRPlay v2\\engine\\sdk', 'emulator']),
    'C:\\sdk\\sdkmanager.bat "--sdk_root=D:\\MSRPlay v2\\engine\\sdk" emulator');
});

(async () => {
  // Retry: fails twice with mocked download-failure, succeeds on 3rd.
  let calls = 0;
  const retries = [];
  const result = await L.withRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('Warning: Failed to download package!');
    return 'installed';
  }, { attempts: 3, delayMs: 1, sleep: async () => {}, onRetry: (e, next, total) => retries.push(next + '/' + total) });
  assert.strictEqual(result, 'installed');
  assert.strictEqual(calls, 3);
  assert.deepStrictEqual(retries, ['2/3', '3/3']);
  passed += 1; console.log('ok - withRetry succeeds on 3rd attempt after download failures');

  // Retry exhausted: throws last error after exactly 3 attempts.
  let calls2 = 0;
  await assert.rejects(
    L.withRetry(async () => { calls2 += 1; throw new Error('connection reset'); },
      { attempts: 3, delayMs: 1, sleep: async () => {} }),
    /connection reset/);
  assert.strictEqual(calls2, 3);
  passed += 1; console.log('ok - withRetry gives up after 3 attempts');

  console.log('\nAll ' + passed + ' setup-retry tests passed');
})().catch((e) => { console.error(e); process.exit(1); });

// (appended checks run synchronously at load, before async block resolves)
