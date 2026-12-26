import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));
test('download portal maps every supported desktop architecture to the current desktop build matrix', async () => {
  const keys = Object.keys(manifest.assets).sort();
  assert.deepEqual(keys, ['linux-arm64', 'linux-x64', 'macos-arm64', 'macos-x64', 'windows-arm64', 'windows-x64', 'windows-x86']);
  assert.deepEqual(Object.keys(manifest.alternates).sort(), ['linux-arm64', 'linux-x64']);
  const workflow = await readFile(new URL('../.github/workflows/release-v11-deep.yml', import.meta.url), 'utf8');
  for (const platform of ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64']) {
    assert.ok(workflow.includes('platform: ' + platform), 'missing build target ' + platform);
  }
  assert.ok(workflow.includes('bundle: nsis'));
  assert.ok(workflow.includes('bundle: appimage,deb'));
  assert.ok(workflow.includes('bundle: dmg'));
  assert.ok(workflow.includes('npx tauri build --bundles'));
  assert.ok(workflow.includes('scripts/package-platform-release.mjs'));
  assert.ok(workflow.includes('scripts/sync-release-manifest.mjs'));
  assert.ok(workflow.includes('native-app/package.json'));
  assert.ok(workflow.includes('Publish v12.0.1 only after every platform passes'));
  assert.ok(workflow.includes('RELEASE_TAG: v12.0.1'));
  assert.match(workflow, /startsWith\(github\.event\.head_commit\.message, 'Prepare Titan LLM Studio 12\.0\.1 release'\)/);
  assert.ok(workflow.includes('gh release delete'));
  assert.doesNotMatch(workflow, /llama-server|build-llama-runtime/);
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
test('12.0.1 app packages stay aligned while the public manifest follows the last verified published release', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const appPkg = JSON.parse(await readFile(new URL('../native-app/package.json', import.meta.url), 'utf8'));
  const tauri = JSON.parse(await readFile(new URL('../native-app/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const cargo = await readFile(new URL('../native-app/src-tauri/Cargo.toml', import.meta.url), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '12.0.1');
  assert.equal(appPkg.version, pkg.version);
  assert.equal(tauri.version, pkg.version);
  assert.ok(cargo.includes('version = "12.0.1"'));
  assert.ok(['11.0.0', '12.0.0'].includes(manifest.version));
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), `v${manifest.version}`);
  for (const asset of [...Object.values(manifest.assets), ...Object.values(manifest.alternates).flat()]) {
    if (asset.status === 'published') {
      assert.ok(asset.url.includes(`/download/v${manifest.version}/`));
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    }
  }
});
