#!/usr/bin/env node
/**
 * `npm run cap:android`'s build step.
 *
 * `gradlew.bat` is a Windows batch file, so `cd android && gradlew.bat …` only
 * works when npm's script shell is cmd; under Git Bash it fails with
 * "'gradlew.bat' is not recognized" even though the file is right there. This
 * runs it through `cmd /c`, which works from every shell, then copies the APK
 * next to the project with its version in the name so the file in the tree is
 * never an older build.
 *
 * Gradle 8.14 cannot parse the system JDK 26 — `android/gradle.properties` pins
 * the JDK 21 installed on this machine.
 */
const { copyFileSync, existsSync, statSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');

const root = resolve(__dirname, '..');
const android = join(root, 'android');
const wrapper = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const version = require(join(root, 'package.json')).version;

if (!existsSync(join(android, wrapper))) {
  console.error(`[android] ${wrapper} not found in ${android} — run: npx cap add android`);
  process.exit(1);
}

const command = process.platform === 'win32' ? '.\\gradlew.bat assembleDebug' : './gradlew assembleDebug';
const [bin, args] = process.platform === 'win32' ? ['cmd', ['/c', command]] : [join(android, wrapper), ['assembleDebug']];

console.log(`[android] ${command} (JDK from android/gradle.properties)`);
const run = spawnSync(bin, args, { cwd: android, stdio: 'inherit', env: { ...process.env } });
if (run.error) throw run.error;
if (run.status !== 0) {
  console.error(`[android] gradle failed (exit ${run.status})`);
  process.exit(run.status ?? 1);
}

const built = join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(built)) {
  console.error(`[android] gradle reported success but ${built} is missing`);
  process.exit(1);
}

const target = join(root, `SpendLens-${version}-debug.apk`);
copyFileSync(built, target);
const mb = (statSync(target).size / 1048576).toFixed(1);
console.log(`[android] ${target} (${mb} MB)`);
