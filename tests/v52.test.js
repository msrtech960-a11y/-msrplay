const fs=require('fs'),assert=require('assert');
const s=fs.readFileSync(__dirname+'/../app/main.js','utf8');
assert(s.includes('CLASSPATH=/data/local/tmp/msr-wallpaper-helper.dex app_process'));
assert(s.includes('CLASSPATH=/data/local/tmp/msr-clipboard-helper.dex app_process'));
assert(!s.includes('-Djava.class.path=/sdcard'));
assert(s.includes("'/data/local/tmp/msr-wallpaper'"));
assert(s.includes('msr-logo-v4:'));
assert(s.includes('[clipboard] helper jawab'));
console.log('v52 PASS');
