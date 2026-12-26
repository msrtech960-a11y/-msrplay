const fs=require('fs'),assert=require('assert');
const s=fs.readFileSync(__dirname+'/../app/main.js','utf8');
assert(s.includes('CLASSPATH=/data/local/tmp/msr-wallpaper-helper.dex app_process'));
// v5.3: clipboard dex replaced by helper APK service
assert(!s.includes('-Djava.class.path=/sdcard'));
assert(s.includes("'/data/local/tmp/msr-wallpaper'"));
assert(s.includes('msr-logo-v5:'));
assert(s.includes('[clipboard] helper service jawab'));
console.log('v52 PASS');
