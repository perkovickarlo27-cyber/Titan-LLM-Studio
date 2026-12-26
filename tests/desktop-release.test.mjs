import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async p => readFile(new URL(p, import.meta.url), 'utf8');

test('all app metadata targets 12.0.1 while the website stays on the last verified release until the new installers exist', async () => {
  const root = JSON.parse(await read('../package.json'));
  const app = JSON.parse(await read('../native-app/package.json'));
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  assert.equal(root.version, '12.0.1');
  assert.equal(app.version, '12.0.1');
  assert.equal(conf.version, '12.0.1');
  assert.match(cargo, /version = "12.0.1"/);
  assert.ok(['11.0.0', '12.0.0', '12.0.1'].includes(manifest.version));
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), `v${manifest.version}`);
});

test('Tauri JavaScript and Rust plugin versions stay compatible', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const pkg = JSON.parse(await read('../native-app/package.json'));
  for (const [npmName, marker] of [
    ['@tauri-apps/plugin-fs', 'tauri-plugin-fs = "='],
    ['@tauri-apps/plugin-dialog', 'tauri-plugin-dialog = "='],
  ]) {
    const start = cargo.indexOf(marker);
    assert.notEqual(start, -1);
    const valueStart = start + marker.length;
    const valueEnd = cargo.indexOf('"', valueStart);
    assert.equal(pkg.dependencies[npmName], cargo.slice(valueStart, valueEnd));
  }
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

test('Titan desktop branding keeps the real PNG identity and accessible intro controls', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const styles = await read('../native-app/frontend/src/style.css');
  assert.match(frontend, /id="os-intro"/);
  assert.match(frontend, /TITAN LLM STUDIO/);
  assert.match(frontend, /titan-icon-512\.png/);
  assert.match(frontend, /id="intro-skip"/);
  assert.match(frontend, /function playDesktopBrandIntro/);
  assert.match(styles, /prefers-reduced-motion:reduce/);
});

test('desktop bundle has platform icon resources configured', async () => {
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  assert.ok(conf.bundle.icon.includes('icons/icon.ico'));
  assert.ok(conf.bundle.icon.includes('icons/128x128.png'));
  assert.ok(conf.bundle.icon.includes('icons/icon.png'));
  assert.ok(conf.bundle.icon.includes('icons/icon.icns'));
  assert.equal(conf.bundle.windows.nsis.installerIcon, 'icons/icon.ico');
  assert.equal(conf.bundle.windows.nsis.uninstallerIcon, 'icons/icon.ico');
  assert.deepEqual(conf.bundle.windows.webviewInstallMode, { type: 'embedBootstrapper', silent: true });
});

test('mobile installers are not advertised in the desktop manifest', async () => {
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.equal(manifest.assets['android-arm64'], undefined);
  const site = await read('../site/index.html');
  assert.doesNotMatch(site, /data-platform="android-arm64"/);
});

test('seven platform installer builds compile the embedded runtime and do not bundle llama-server', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const packaged = await read('../scripts/package-platform-release.mjs');
  for (const platform of [
    'windows-x86','windows-x64','windows-arm64',
    'linux-x64','linux-arm64','macos-x64','macos-arm64',
  ]) assert.ok(workflow.includes('platform: ' + platform), 'missing build target: ' + platform);
  assert.match(workflow, /npx tauri build --bundles/);
  assert.match(workflow, /npx tauri icon frontend\/public\/assets\/titan-icon-512\.png/);
  assert.match(workflow, /ilammy\/msvc-dev-cmd@v1/);
  assert.match(workflow, /Install verified Vulkan SDK for Windows x64/);
  assert.match(workflow, /Join-Path \$sdk 'Lib'/);
  assert.match(workflow, /vulkan-1\.lib/);
  assert.match(workflow, /Add-Content \$env:GITHUB_ENV "LIB=\$env:LIB"/);
  assert.match(workflow, /Verify Vulkan MSVC import library can link \(Windows x64\)/);
  assert.match(workflow, /PFN_vkEnumerateInstanceVersion/);
  assert.match(workflow, /glslc/);
  assert.ok(cargo.includes('vendor/tauri-plugin-llama-crab'));
  assert.ok(cargo.includes('version = "=0.1.8"'));
  assert.match(rust, /tauri_plugin_llama_crab::init\(\)/);
  assert.doesNotMatch(workflow, /llama-server|build-llama-runtime/);
  assert.doesNotMatch(rust, /llama-server|TcpListener::bind|process_chat_sse_line/);
  assert.doesNotMatch(cargo, /llama-server/);
  assert.match(packaged, /Titan\.LLM\.Studio_/);
  assert.match(packaged, /createHash\('sha256'\)/);
});

test('release waits for every platform, publishes v12.0.1 and updates the website manifest from verified assets', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  assert.match(workflow, /needs: \[quality, native-check, build, diagnostics\]/);
  assert.match(workflow, /gh release delete "\$tag" --yes --cleanup-tag/);
  assert.match(workflow, /git push origin "\$tag"/);
  assert.match(workflow, /overwrite_files: true/);
  assert.match(workflow, /node scripts\/sync-release-manifest\.mjs/);
  assert.match(workflow, /RELEASE_TAG: v12\.0\.1/);
  assert.match(workflow, /sha256sum --check/);
});

test('GPU inference is compiled in-process per desktop architecture with CPU fallback', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(cargo, /target_arch = "x86_64"/);
  assert.match(cargo, /features = \["vulkan"\]/);
  assert.match(rust, /Embedded llama\.cpp Vulkan backend is compiled/);
  assert.match(rust, /Embedded llama\.cpp Metal backend is available/);
  assert.ok(cargo.includes('target_os = "macos"'));
  assert.ok(cargo.includes('features = ["metal"]'));
  assert.match(frontend, /embeddedRuntime\.load\(\{\.\.\.modelArgs,nGpuLayers:0\}\)/);
  assert.match(frontend, /Embedded GPU allocation failed/);
});

test('the website downloads verified assets and explains its real embedded inference engine', async () => {
  const site = await read('../site/index.html');
  const css = await read('../site/brand-refresh.css');
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.match(site, /embedded llama\.cpp engine/);
  assert.match(site, /without a separate model-server process/);
  assert.match(site, /local inference HTTP port/);
  assert.match(site, /href="brand-refresh\.css"/);
  assert.match(css, /--brand:#171717/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  for (const asset of Object.values(manifest.assets)) {
    if (asset.status === 'published') {
      assert.ok(asset.url.includes(`/download/v${manifest.version}/`));
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    }
  }
});


test('deep release workflow verifies nested CMake toolchains and collects every platform failure', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  const armToolchain = await read('../native-app/src-tauri/ci/arm64-windows-llvm.cmake');
  const packaged = await read('../scripts/package-platform-release.mjs');
  assert.match(workflow, /Resolve and verify the real Windows Ninja executable/);
  assert.match(workflow, /Get-Command ninja\.exe -All/);
  assert.match(workflow, /safeNinjaDir = 'C:\\titan-tools'/);
  assert.match(workflow, /Copy-Item -LiteralPath \$ninja -Destination \$safeNinja/);
  assert.match(workflow, /Using safe Ninja path for every nested CMake project/);
  assert.match(workflow, /Build embedded Titan installer \(Windows\)[\s\S]*?shell: pwsh/);
  assert.match(workflow, /Get-Command link\.exe/);
  assert.match(workflow, /VCToolsInstallDir/);
  assert.match(workflow, /CMAKE_GENERATOR=Ninja Multi-Config/);
  assert.match(workflow, /Configure short Cargo target directory \(Windows\)[\s\S]*?CARGO_TARGET_DIR=\$target/);
  assert.doesNotMatch(workflow, /CARGO_TARGET_DIR:\s*\$\{\{\s*runner\.os/);
  assert.ok(workflow.includes('vulkan-shaders-gen-prefix/src/vulkan-shaders-gen-build'));
  assert.ok(workflow.includes('project(TitanNestedProbe C CXX)'));
  assert.ok(workflow.includes('Deep ExternalProject build path length'));
  assert.ok(packaged.includes('process.env.CARGO_TARGET_DIR'));
  assert.ok(packaged.includes('path.resolve(process.env.CARGO_TARGET_DIR)'));
  assert.match(workflow, /CMAKE_MAKE_PROGRAM/);
  assert.match(workflow, /windows-x64-vulkan\.cmake/);
  assert.match(workflow, /Prove nested CMake can execute Ninja and MSVC/);
  assert.match(workflow, /id: windows_preflight/);
  assert.match(workflow, /install\(TARGETS titan_nested_probe ARCHIVE DESTINATION lib\)/);
  assert.match(workflow, /windows-nested-cmake\.log/);
  assert.match(workflow, /No CMake cache exists; the platform failed before native compilation\./);
  assert.ok(workflow.includes('target_dir="${CARGO_TARGET_DIR:-native-app/src-tauri/target}"'));
  assert.ok(workflow.includes('find "$target_dir" -name CMakeCache.txt'));
  const legacyWorkflow = await read('../.github/workflows/release.yml');
  assert.match(legacyWorkflow, /Legacy Titan release workflow/);
  assert.doesNotMatch(legacyWorkflow, /branches: \[main/);
  assert.match(workflow, /Prove nested CMake can execute Ninja and MSVC/);
  assert.match(workflow, /ExternalProject_Add/);
  assert.match(workflow, /fail-fast: false/);
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /titan-diagnostics-/);
  assert.match(workflow, /Aggregate all platform errors/);
  assert.match(workflow, /needs\.diagnostics\.result == 'success'/);
  assert.match(workflow, /  build:[\s\S]*?needs: \[quality\]/);
  assert.match(workflow, /  publish:[\s\S]*?needs: \[quality, native-check, build, diagnostics\]/);
  assert.match(workflow, /Build embedded Titan installer \(Linux and macOS\)[\s\S]*?shell: bash/);
  assert.match(workflow, /MACOSX_DEPLOYMENT_TARGET="11\.0"/);
  assert.match(workflow, /CMAKE_OSX_DEPLOYMENT_TARGET="11\.0"/);
  assert.match(workflow, /macos-deployment\.cmake/);
  assert.doesNotMatch(workflow, /MACOSX_DEPLOYMENT_TARGET="10\.15"/);
  assert.doesNotMatch(workflow, /CMAKE_OSX_DEPLOYMENT_TARGET="10\.15"/);
  assert.match(armToolchain, /CMAKE_SYSTEM_PROCESSOR arm64/);
  assert.match(armToolchain, /CMAKE_C_COMPILER clang-cl/);
  assert.match(armToolchain, /CMAKE_CXX_COMPILER clang-cl/);
  assert.match(armToolchain, /\/EHsc/);
  const windowsVulkanToolchain = await readFile(new URL('../native-app/src-tauri/ci/windows-x64-vulkan.cmake', import.meta.url), 'utf8');
  assert.match(windowsVulkanToolchain, /CMAKE_MAKE_PROGRAM/);
  assert.match(windowsVulkanToolchain, /TITAN_NINJA_EXECUTABLE/);
  assert.match(windowsVulkanToolchain, /configured Ninja executable does not exist/);
  assert.match(windowsVulkanToolchain, /Ninja must use a path without spaces/);
  const macToolchain = await readFile(new URL('../native-app/src-tauri/ci/macos-deployment.cmake', import.meta.url), 'utf8');
  assert.match(macToolchain, /CMAKE_OSX_DEPLOYMENT_TARGET.*11\.0/);
  assert.match(armToolchain, /arm64-pc-windows-msvc/);
});


test('release packaging reads the short Cargo target directory used by every platform build', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  const packaged = await read('../scripts/package-platform-release.mjs');
  assert.match(workflow, /Configure short Cargo target directory \(Windows\)[\s\S]*?CARGO_TARGET_DIR=\$target/);
  assert.match(workflow, /Configure short Cargo target directory \(Linux and macOS\)[\s\S]*?CARGO_TARGET_DIR=\$target/);
  assert.doesNotMatch(workflow, /CARGO_TARGET_DIR:\s*\$\{\{\s*runner\.os/);
  assert.ok(workflow.includes('target_dir="${CARGO_TARGET_DIR:-native-app/src-tauri/target}"'));
  assert.ok(packaged.includes('const cargoTargetDir = process.env.CARGO_TARGET_DIR'));
  assert.ok(packaged.includes("path.join(cargoTargetDir, config.target, 'release/bundle')"));
});
