import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('../site/release-manifest.json'));

test('the existing public manifest keeps its published desktop target keys', () => {
  assert.deepEqual(Object.keys(manifest.assets).sort(), [
    'linux-arm64', 'linux-x64', 'macos-arm64', 'macos-x64',
    'windows-arm64', 'windows-x64', 'windows-x86'
  ]);
  assert.deepEqual(Object.keys(manifest.alternates).sort(), ['linux-arm64', 'linux-x64']);
});

test('public release entries have verified HTTPS links and SHA-256 sidecars', () => {
  for (const asset of [...Object.values(manifest.assets), ...Object.values(manifest.alternates).flat()]) {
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

test('release workflow remains paused and cannot build or publish from branch pushes', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.ok(workflow.includes('Titan release pipeline (paused)'));
  assert.ok(workflow.includes('workflow_dispatch:'));
  assert.equal(workflow.includes('push:'), false);
  assert.doesNotMatch(workflow, /tauri build|cargo build|upload-artifact|softprops\/action-gh-release/i);
  assert.doesNotMatch(workflow, /llama-server|llama\.cpp|VULKAN_SDK/i);
});

test('preview verification runs source checks without producing installers or release assets', async () => {
  const workflow = await read('../.github/workflows/preview-checks.yml');
  assert.ok(workflow.includes('npm run check'));
  assert.ok(workflow.includes('npm run build'));
  assert.ok(workflow.includes('cargo check'));
  assert.ok(workflow.includes('cargo test --lib'));
  assert.doesNotMatch(workflow, /tauri build --bundles|upload-artifact|softprops\/action-gh-release/i);
});

test('release manifest synchronizer still validates architecture-specific files and checksums', async () => {
  const script = await read('../scripts/sync-release-manifest.mjs');
  for (const key of ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64']) {
    assert.ok(script.includes(`'${key}'`));
  }
  assert.match(script, /Missing SHA-256 sidecar/);
  assert.match(script, /Required DEB package missing/);
  assert.match(script, /Required release asset missing/);
});

test('10.0 preview package versions stay aligned while the public manifest stays on Alpha.9', async () => {
  const pkg = JSON.parse(await read('../package.json'));
  const appPkg = JSON.parse(await read('../native-app/package.json'));
  const tauri = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  assert.equal(pkg.version, '10.0.0');
  assert.equal(appPkg.version, pkg.version);
  assert.equal(tauri.version, pkg.version);
  assert.match(cargo, /version = "10.0.0"/);
  assert.equal(manifest.version, '3.0.0-alpha.9');
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), 'v' + manifest.version);
});

test('website release API and installer buttons remain safe and verified', async () => {
  const { safeExternalDownloadUrl } = await import('../site/download-safety.js');
  const valid = 'https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v1.0.0/Titan.LLM.Studio_1.0.0_x64-setup.exe';
  assert.equal(safeExternalDownloadUrl(valid), valid);
  for (const invalid of ['', null, 'javascript:alert(1)', 'http://example.com/file.exe', '/relative/file.exe', 'file:///etc/passwd']) {
    assert.equal(safeExternalDownloadUrl(invalid), '#');
  }
});
