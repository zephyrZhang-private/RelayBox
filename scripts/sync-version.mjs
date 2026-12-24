import fs from 'node:fs';
import path from 'node:path';

const rawTag = (process.env.RELEASE_TAG || process.argv[2] || '').trim();
const version = rawTag.replace(/^[vV]/, '');

if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(version)) {
  console.log(`Skip version sync: non-semver tag "${rawTag}"`);
  process.exit(0);
}

const root = process.cwd();

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = version;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
tauriConf.version = version;
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');

const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
const cargo = fs.readFileSync(cargoPath, 'utf8');
const nextCargo = cargo.replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`);
if (nextCargo === cargo && !cargo.includes(`version = "${version}"`)) {
  throw new Error('Failed to locate package version in src-tauri/Cargo.toml');
}
fs.writeFileSync(cargoPath, nextCargo, 'utf8');

console.log(`Synced RelayBox version to ${version} (package.json, tauri.conf.json, Cargo.toml)`);
