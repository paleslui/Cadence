// Bumps the Android versionCode (and mirrors package.json's version into
// versionName). Android refuses to install an APK whose versionCode is lower
// than the installed one, and installers like Obtainium use it to spot updates —
// so every release needs a fresh number.
import { readFileSync, writeFileSync } from 'node:fs';

const GRADLE = 'android/app/build.gradle';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

let g = readFileSync(GRADLE, 'utf8');
const current = Number(/versionCode\s+(\d+)/.exec(g)?.[1] ?? 0);
const next = current + 1;

g = g.replace(/versionCode\s+\d+/, `versionCode ${next}`);
g = g.replace(/versionName\s+"[^"]*"/, `versionName "${pkg.version}"`);
writeFileSync(GRADLE, g);

console.log(`versionCode ${current} -> ${next}   versionName ${pkg.version}`);
