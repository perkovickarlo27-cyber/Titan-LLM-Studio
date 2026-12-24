import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = async p => readFile(new URL(p, import.meta.url), 'utf8');

test('release pipeline is paused and cannot publish binaries or GitHub releases', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.match(workflow, /Titan release pipeline \(paused\)/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.doesNotMatch(workflow, /tauri build|cargo build|upload-artifact|softprops\/action-gh-release|create-release/i);
  assert.doesNotMatch(workflow, /llama-server|llama\.cpp|VULKAN_SDK|GGML_VULKAN/i);
});

test('preview verification is limited to tests, frontend build and native Rust checks', async () => {
  const workflow = await read('../.github/workflows/preview-checks.yml');
  assert.match(workflow, /preview\/titan-server-engine-desktop-2026-12-24/);
  assert.match(workflow, /npm run check/);
  assert.match(workflow, /npm run build/);
  assert.match(workflow, /cargo check/);
  assert.match(workflow, /cargo test --lib/);
  assert.match(workflow, /cancel-in-progress: true/);
  assert.doesNotMatch(workflow, /upload-artifact|softprops\/action-gh-release|tauri build --bundles|publish/i);
});

test('Tauri JavaScript and Rust plugin versions stay compatible', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const pkg = JSON.parse(await read('../native-app/package.json'));
  for (const [npmName, marker] of [
    ['@tauri-apps/plugin-fs', 'tauri-plugin-fs = "='],
    ['@tauri-apps/plugin-dialog', 'tauri-plugin-dialog = "='],
  ]) {
    const start = cargo.indexOf(marker);
    assert.notEqual(start, -1, `Missing pinned Rust crate version for ${npmName}`);
    const valueStart = start + marker.length;
    const valueEnd = cargo.indexOf('"', valueStart);
    assert.equal(pkg.dependencies[npmName], cargo.slice(valueStart, valueEnd));
  }
});

test('the first-party Titan Engine uses no llama, Vulkan or external streaming runtime dependencies', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const gguf = await read('../native-app/src-tauri/src/engine/gguf.rs');
  assert.doesNotMatch(cargo, /llama|vulkan|futures-util|tokio\s*=/i);
  assert.doesNotMatch(rust, /llama-server|llama\.cpp|TcpListener|Child\s*\{|VULKAN_SDK/i);
  assert.match(rust, /engine::gguf::inspect_file/);
  assert.match(gguf, /pub fn inspect_file/);
  assert.match(gguf, /MAX_METADATA_BYTES/);
});

test('Vite uses the real frontend folder as its build root and Tauri output directory', async () => {
  const vite = await read('../native-app/vite.config.js');
  const entry = await read('../native-app/frontend/index.html');
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  assert.match(vite, /root: 'frontend'/);
  assert.match(vite, /publicDir: 'public'/);
  assert.match(vite, /outDir: 'dist'/);
  assert.match(entry, /src="\/src\/main\.js"/);
  assert.equal(conf.build.frontendDist, '../frontend/dist');
});

test('desktop first launch uses Titan logo reveal and respects reduced motion', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const styles = await read('../native-app/frontend/src/style.css');
  const design = await read('../native-app/frontend/src/design-system.css');
  assert.match(frontend, /id="os-intro"/);
  assert.match(frontend, /TITAN LLM STUDIO/);
  assert.match(frontend, /titan-icon-512\.png/);
  assert.match(frontend, /id="intro-skip"/);
  assert.match(frontend, /function playDesktopBrandIntro/);
  assert.match(styles, /@keyframes titan-os-title/);
  assert.match(styles, /@keyframes titan-os-logo/);
  assert.match(design, /@media\(prefers-reduced-motion:reduce\)/);
});

test('native chat stays disabled until Titan implements token generation', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /inference_ready:\s*false/);
  assert.match(rust, /native transformer inference and token-generation kernels are not implemented yet/i);
  assert.match(frontend, /!state\.inferenceReady/);
  assert.match(frontend, /Titan will not send this prompt to a different runtime/);
  assert.doesNotMatch(rust, /reqwest::Client|TcpListener|process_chat_sse_line/);
});

test('desktop app has actual platform icon resources configured', async () => {
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  assert.ok(conf.bundle.icon.includes('icons/icon.ico'));
  assert.ok(conf.bundle.icon.includes('icons/128x128.png'));
  assert.ok(conf.bundle.icon.includes('icons/icon.png'));
  assert.ok(conf.bundle.icon.includes('icons/icon.icns'));
  assert.equal(conf.productName, 'Titan LLM Studio');
  assert.equal(conf.app.windows[0].title, 'Titan LLM Studio');
});

test('the published manifest is preserved and does not advertise mobile builds', async () => {
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.deepEqual(Object.keys(manifest.assets).sort(), ['linux-arm64','linux-x64','macos-arm64','macos-x64','windows-arm64','windows-x64','windows-x86']);
  assert.equal(manifest.assets['android-arm64'], undefined);
  const site = await read('../site/index.html');
  assert.doesNotMatch(site, /data-platform="android-arm64"/);
});

test('10.0 preview package versions stay aligned while the published manifest is unchanged', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  const appPkg = JSON.parse(await read('../native-app/package.json'));
  const sitePkg = JSON.parse(await read('../package.json'));
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.match(cargo, /version = "10.0.0"/);
  for (const version of [conf.version, appPkg.version, sitePkg.version]) assert.equal(version, '10.0.0');
  assert.equal(manifest.version, '3.0.0-alpha.9');
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), 'v' + manifest.version);
});

test('download URLs and the dormant publisher keep strict validation', async () => {
  const { safeExternalDownloadUrl } = await import('../site/download-safety.js');
  const url = 'https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v1.0.0/Titan.LLM.Studio_1.0.0_x64-setup.exe';
  assert.equal(safeExternalDownloadUrl(url), url);
  assert.equal(safeExternalDownloadUrl('https://github.com/example/titan/releases/download/v1.0.0/app.exe'), '#');
  for (const value of ['', null, 'javascript:alert(1)', 'http://example.com/file.exe', '/relative/file.exe', 'file:///etc/passwd']) {
    assert.equal(safeExternalDownloadUrl(value), '#');
  }
  const script = await read('../scripts/sync-release-manifest.mjs');
  assert.match(script, /Required release asset missing/);
  assert.match(script, /Missing SHA-256 sidecar/);
  assert.match(script, /Invalid SHA-256 sidecar/);
});
