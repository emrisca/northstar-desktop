// Write the updater's latest.json from the signature files of one release.
// Usage: node scripts/updater-manifest.mjs <tag> <folder of .sig files>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [tag, folder] = process.argv.slice(2);
const version = tag.replace(/^v/, '');
const base = `https://github.com/${process.env.GH_REPO || 'emrisca/northstar-desktop'}/releases/download/${tag}`;

const assets = [
  [/_aarch64\.app\.tar\.gz$/, ['darwin-aarch64', 'darwin-aarch64-app']],
  [/-setup\.exe$/, ['windows-x86_64', 'windows-x86_64-nsis']],
  [/\.msi$/, ['windows-x86_64-msi']],
  [/\.AppImage$/, ['linux-x86_64', 'linux-x86_64-appimage']],
  [/\.deb$/, ['linux-x86_64-deb']]
];

const signatures = readdirSync(folder).filter(name => name.endsWith('.sig'));
const platforms = {};
for (const [pattern, keys] of assets) {
  const matches = signatures.filter(name => pattern.test(name.slice(0, -4)));
  if (matches.length !== 1) {
    console.error(`Expected one signature matching ${pattern}, found ${matches.length}.`);
    process.exit(1);
  }
  const entry = {
    signature: readFileSync(join(folder, matches[0]), 'utf8').trim(),
    url: `${base}/${matches[0].slice(0, -4)}`
  };
  for (const key of keys) platforms[key] = entry;
}

const notes = 'Download the installer below. Existing installs will offer this version from the app.\n\nmacOS: double-click a .northstar project, or use File > Open Project for a .northstar.json written by an older build. Windows/Linux: the package metadata declares both suffixes.';
console.log(JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2));
