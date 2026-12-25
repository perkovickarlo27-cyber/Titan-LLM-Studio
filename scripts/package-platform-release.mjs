import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(await fs.readFile(path.join(root, 'native-app/package.json'), 'utf8')).version;
const platform = process.argv[2];
const targets = {
  'windows-x86': {
    target: 'i686-pc-windows-msvc',
    assets: [{ folder: 'nsis', extension: '.exe', suffix: '_x86-setup.exe' }],
  },
  'windows-x64': {
    target: 'x86_64-pc-windows-msvc',
    assets: [{ folder: 'nsis', extension: '.exe', suffix: '_x64-setup.exe' }],
  },
  'windows-arm64': {
    target: 'aarch64-pc-windows-msvc',
    assets: [{ folder: 'nsis', extension: '.exe', suffix: '_arm64-setup.exe' }],
  },
  'linux-x64': {
    target: 'x86_64-unknown-linux-gnu',
    assets: [
      { folder: 'appimage', extension: '.AppImage', suffix: '_amd64.AppImage' },
      { folder: 'deb', extension: '.deb', suffix: '_amd64.deb' },
    ],
  },
  'linux-arm64': {
    target: 'aarch64-unknown-linux-gnu',
    assets: [
      { folder: 'appimage', extension: '.AppImage', suffix: '_aarch64.AppImage' },
      { folder: 'deb', extension: '.deb', suffix: '_arm64.deb' },
    ],
  },
  'macos-x64': {
    target: 'x86_64-apple-darwin',
    assets: [{ folder: 'dmg', extension: '.dmg', suffix: '_x64.dmg' }],
  },
  'macos-arm64': {
    target: 'aarch64-apple-darwin',
    assets: [{ folder: 'dmg', extension: '.dmg', suffix: '_aarch64.dmg' }],
  },
};

const config = targets[platform];
if (!config) throw new Error(`Unsupported Titan platform key: ${platform || '(missing)'}`);
if (version !== '12.0.0') throw new Error(`Expected native package version 12.0.0, found ${version}`);

const cargoTargetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(process.env.CARGO_TARGET_DIR)
  : path.join(root, 'native-app/src-tauri/target');

const outDir = path.join(root, 'release-assets');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const bundleRoot = path.join(cargoTargetDir, config.target, 'release/bundle');
const results = [];
for (const asset of config.assets) {
  const dir = path.join(bundleRoot, asset.folder);
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith(asset.extension))
    .map(entry => path.join(dir, entry.name));
  if (files.length !== 1) {
    throw new Error(`${platform}: expected exactly one ${asset.extension} in ${dir}, found ${files.length}`);
  }

  const source = files[0];
  const name = `Titan.LLM.Studio_${version}${asset.suffix}`;
  const destination = path.join(outDir, name);
  const stat = await fs.stat(source);
  if (stat.size < 1024 * 1024) throw new Error(`Installer is unexpectedly small: ${source} (${stat.size} bytes)`);
  await fs.copyFile(source, destination);

  const hash = crypto.createHash('sha256').update(await fs.readFile(destination)).digest('hex');
  await fs.writeFile(`${destination}.sha256`, `${hash}  ${name}\n`, 'utf8');
  results.push({ name, bytes: stat.size, sha256: hash });
}

console.log(JSON.stringify({ platform, target: config.target, assets: results }, null, 2));
