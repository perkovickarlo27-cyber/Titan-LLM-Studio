import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));

test('download portal exposes Windows, Linux and macOS desktop targets built by CI', async () => {
  const keys = Object.keys(manifest.assets).sort();
  assert.deepEqual(keys, ['linux-arm64', 'linux-x64', 'macos-arm64', 'macos-x64', 'windows-arm64', 'windows-x64', 'windows-x86']);
  assert.deepEqual(Object.keys(manifest.alternates).sort(), ['linux-arm64', 'linux-x64']);
  const workflow = await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /windows-11-arm/);
  assert.match(workflow, /ubuntu-22\.04/);
  assert.match(workflow, /ubuntu-22\.04-arm/);
  assert.match(workflow, /macos-15-intel/);
  assert.match(workflow, /macos-15/);
  assert.match(workflow, /tauri build --bundles dmg/);
  assert.match(workflow, /tauri build --bundles nsis/);
  assert.match(workflow, /tauri build --bundles appimage,deb/);
  assert.doesNotMatch(workflow, /tauri android build --apk/);
  assert.ok(workflow.includes('require("./native-app/package.json").version'));
  assert.equal(workflow.includes('tag="v3.0.0-alpha.7"'), false);
  assert.ok(workflow.includes("prerelease: ${{ contains(steps.release_meta.outputs.tag_name, '-alpha')"));
  assert.ok(workflow.includes("contains(steps.release_meta.outputs.tag_name, '-beta')"));
  assert.ok(workflow.includes("contains(steps.release_meta.outputs.tag_name, '-rc')"));
});

test('download manifest exposes verified assets and publishes both macOS architectures', () => {
  for (const [key, asset] of Object.entries(manifest.assets)) {
    if (asset.status === 'published') {
      assert.match(asset.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/i);
      assert.ok(asset.name);
      assert.ok(asset.size);
    } else {
      assert.equal(asset.status, 'not-published');
      assert.equal(asset.url, '');
      assert.equal(asset.sha256, '');
    }
  }
  for (const asset of Object.values(manifest.alternates).flat()) {
    if (asset.status === 'published') {
      assert.match(asset.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/i);
      assert.ok(asset.name);
      assert.ok(asset.size);
    } else {
      assert.equal(asset.status, 'not-published');
      assert.equal(asset.url, '');
      assert.equal(asset.sha256, '');
    }
  }
});

test('release sync maps architecture-specific assets and requires checksums for every format', async () => {
  const script = await readFile(new URL('../scripts/sync-release-manifest.mjs', import.meta.url), 'utf8');
  for (const key of ['windows-x86', 'windows-x64', 'windows-arm64', 'linux-x64', 'linux-arm64', 'macos-x64', 'macos-arm64']) assert.ok(script.includes(`'${key}'`));
  assert.match(script, /_x86-setup/);
  assert.match(script, /_x64-setup/);
  assert.match(script, /_arm64-setup/);
  assert.match(script, /aarch64/);
  assert.match(script, /\.AppImage/);
  assert.match(script, /\.deb/);
  assert.match(script, /Missing SHA-256 sidecar/);
  assert.match(script, /Required DEB package missing/);
  assert.doesNotMatch(script, /key === 'macos-arm64'[\s\S]{0,500}status: 'coming_soon'/);
});

test('11.0.0 app packages and public manifest stay aligned with the genuine release', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const appPkg = JSON.parse(await readFile(new URL('../native-app/package.json', import.meta.url), 'utf8'));
  const tauri = JSON.parse(await readFile(new URL('../native-app/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const cargo = await readFile(new URL('../native-app/src-tauri/Cargo.toml', import.meta.url), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '11.0.0');
  assert.equal(appPkg.version, pkg.version);
  assert.equal(tauri.version, pkg.version);
  assert.match(cargo, /version = "11\\.0\\.0"/);
  assert.equal(manifest.version, '11.0.0');
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), 'v11.0.0');
  for (const asset of [...Object.values(manifest.assets), ...Object.values(manifest.alternates).flat()]) {
    if (asset.status === 'published') {
      assert.match(asset.url, /\\/download\\/v11\\.0\\.0\\//);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    }
  }
});
