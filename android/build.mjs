// Builds the Android app without Gradle. Needs a JDK 17 and Google's build tools 35 and platform 35:
//   ANDROID_TOOLS=folder with jdk/, build-tools/, platform/ and json.jar    node android/build.mjs [test|serve|apk]
// To sign a release, set KEYSTORE and KEYSTORE_PASS_FILE. Otherwise a throwaway key is made.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const here = import.meta.dirname, T = process.env.ANDROID_TOOLS, out = path.join(here, 'out'), what = process.argv[2] || 'apk';
if (!T) { console.error('Set ANDROID_TOOLS first.'); process.exit(1); }
const deep = (d, name) => { if (fs.existsSync(path.join(d, name))) return d; for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(d, e.name, name))) return path.join(d, e.name); throw new Error(`${name} not found in ${d}`); };
const exe = process.platform === 'win32' ? '.exe' : '', jdk = path.join(deep(path.join(T, 'jdk'), 'bin'), 'bin'), bt = deep(path.join(T, 'build-tools'), 'zipalign' + exe), droid = path.join(deep(path.join(T, 'platform'), 'android.jar'), 'android.jar'), json = path.join(T, 'json.jar');
const run = (cmd, ...a) => execFileSync(cmd, a, { stdio: 'inherit' }), java = (...a) => run(path.join(jdk, 'java' + exe), ...a), javac = (...a) => run(path.join(jdk, 'javac' + exe), '-encoding', 'UTF-8', ...a);
const files = (d, ext) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && e.name.endsWith(ext)).map(e => path.join(e.parentPath, e.name));
const VERSION = '0.1.0', CODE = '1', MIN = '26';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'classes'), { recursive: true });

// The pages share the drawings, fonts and firmware list with the computer app.
const pages = path.join(out, 'assets'), ui = path.join(here, '..', 'ui'); fs.cpSync(path.join(here, 'assets'), pages, { recursive: true }); fs.cpSync(path.join(ui, 'fonts'), path.join(pages, 'fonts'), { recursive: true });
for (const c of ['black', 'blue', 'pink', 'white']) fs.copyFileSync(path.join(ui, `disc-${c}.png`), path.join(pages, `disc-${c}.png`));
fs.copyFileSync(path.join(here, '..', 'lib', 'firmware.js'), path.join(pages, 'firmware.js'));

if (what !== 'apk') { // the engine has no Android code, so it runs on a computer
  const classes = path.join(out, 'classes'), src = ['Phone', 'Card', 'Rules', 'Core'].map(n => files(path.join(here, 'src'), `${n}.java`)[0]);
  javac('-Xlint:all,-serial', '-d', classes, '-cp', json, ...src, ...files(path.join(here, 'test'), '.java'));
  java('-cp', classes + path.delimiter + json, `io.github.txkex.discsync.${what === 'serve' ? 'Serve' : 'CoreTest'}`, pages, ...process.argv.slice(3));
} else {
  const f = n => path.join(out, n), aapt = path.join(bt, 'aapt2' + exe), src = files(path.join(here, 'src'), '.java');
  run(aapt, 'compile', '--dir', path.join(here, 'res'), '-o', f('res.zip'));
  run(aapt, 'link', '-I', droid, '--manifest', path.join(here, 'AndroidManifest.xml'), '-A', pages, '--java', f('gen'), '--min-sdk-version', MIN, '--target-sdk-version', '35', '--version-code', CODE, '--version-name', VERSION, '-o', f('base.apk'), f('res.zip'));
  javac('-Xlint:all,-serial,-options,-deprecation', '--release', '11', '-d', f('classes'), '-cp', droid, ...src, ...files(f('gen'), '.java'));
  java('-cp', path.join(bt, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', MIN, '--lib', droid, '--output', out, ...files(f('classes'), '.class'));
  run(path.join(jdk, 'jar' + exe), '-uf', f('base.apk'), '-C', out, 'classes.dex');
  run(path.join(bt, 'zipalign' + exe), '-f', '-p', '4', f('base.apk'), f('aligned.apk'));
  let ks = process.env.KEYSTORE, pass = process.env.KEYSTORE_PASS_FILE;
  if (!ks) { ks = f('test.jks'); pass = f('test.pass'); fs.writeFileSync(pass, 'android'); run(path.join(jdk, 'keytool' + exe), '-genkeypair', '-keystore', ks, '-storepass:file', pass, '-alias', 'discsync', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=DiscSync test'); }
  const apk = f('DiscSync-Android.apk'), sign = path.join(bt, 'lib', 'apksigner.jar');
  java('-jar', sign, 'sign', '--ks', ks, '--ks-pass', 'file:' + pass, '--out', apk, f('aligned.apk')); java('-jar', sign, 'verify', '--min-sdk-version', MIN, '--print-certs', apk);
  console.log(apk, (fs.statSync(apk).size / 1e6).toFixed(2) + ' MB');
}
