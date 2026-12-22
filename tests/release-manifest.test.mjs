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
  assert.match(workflow, /build_macos_arm64:/);
  assert.match(workflow, /inputs\.build_macos_arm64 == true/);
  const publishStart = workflow.indexOf('  publish:');
  const publishBlock = publishStart >= 0 ? workflow.slice(publishStart) : '';
  assert.ok(publishBlock, 'publish job must exist');
  assert.ok(publishBlock.includes("github.event_name == 'pull_request'"));
  assert.ok(publishBlock.includes('Verify the release gate without publishing'));
  assert.ok(publishBlock.includes('needs: [quality, native-check, resolve-lockfiles, windows-x86, windows-x64, windows-arm64, linux-x64, linux-arm64, macos-x64]'));
  assert.equal(publishBlock.includes('macos-arm64'), false, 'Apple Silicon must not block required release targets');
  assert.doesNotMatch(workflow, /tauri android build --apk/);
});

test('download manifest only marks real HTTPS release assets with valid SHA-256 as published', () => {
  for (const [key, asset] of Object.entries(manifest.assets)) {
    if (asset.status === 'published') {
      assert.match(asset.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/i);
      assert.ok(asset.name);
      assert.ok(asset.size);
    } else if (asset.status === 'coming_soon') {
      assert.equal(key, 'macos-arm64', 'Apple Silicon is the only planned platform in this preview');
      assert.equal(asset.url, '');
      assert.equal(asset.sha256, '');
      assert.equal(asset.name, '');
      assert.match(asset.format, /coming soon/i);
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

test('Apple Silicon is marked as coming soon and cannot appear as a verified download', async () => {
  const website = await readFile(new URL('../site/site.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.equal(manifest.assets['macos-arm64'].status, 'coming_soon');
  assert.match(website, /key === 'macos-arm64'/);
  assert.match(website, /Apple Silicon build is coming soon/);
  assert.match(website, /'windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64'/);
  assert.match(html, /class="platform-coming-soon" disabled aria-disabled="true"/);
  assert.match(html, /ARM64 · coming soon/);
  assert.match(html, /data-release-state="macos-arm64">Coming soon/);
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
  assert.match(script, /key === 'macos-arm64'/);
  assert.match(script, /status: 'coming_soon'/);
});

test('app and website versions stay aligned for the native alpha release', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const appPkg = JSON.parse(await readFile(new URL('../native-app/package.json', import.meta.url), 'utf8'));
  const tauri = JSON.parse(await readFile(new URL('../native-app/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, appPkg.version);
  assert.equal(pkg.version, tauri.version);
  assert.ok(['3.0.0-alpha.5', '3.0.0-alpha.6', pkg.version].includes(manifest.version), 'the website stays on the last published release until the new installers are verified');
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), 'v' + manifest.version);
});
