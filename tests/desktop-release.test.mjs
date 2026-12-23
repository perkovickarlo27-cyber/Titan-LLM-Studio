import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = async p => readFile(new URL(p, import.meta.url), 'utf8');

test('desktop release builds Windows, Linux and macOS on exact CPU targets', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  for (const runner of [/windows-latest/, /windows-11-arm/, /ubuntu-22\.04/, /ubuntu-22\.04-arm/, /macos-15-intel/, /runs-on: macos-15/]) assert.match(workflow, runner);
  assert.match(workflow, /needs: \[quality, resolve-lockfiles, windows-x86, windows-x64, windows-arm64, linux-x64, linux-arm64, macos-x64, macos-arm64\]/);
  assert.doesNotMatch(workflow, /android:|ios:/i);
});

test('Windows and Linux llama.cpp runtimes are statically linked CPU builds', async () => {
  const win = await read('../scripts/build-llama-runtime.ps1');
  const linux = await read('../scripts/build-llama-runtime.sh');
  for (const source of [win, linux]) {
    assert.match(source, /BUILD_SHARED_LIBS=OFF/);
    assert.match(source, /GGML_OPENMP=OFF/);
    assert.match(source, /LLAMA_BUILD_SERVER=ON/);
  }
  assert.match(win, /CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded/);
  assert.ok(win.includes("if ($MachineArch -eq 'arm64') { 'ON' } else { 'OFF' }"));
  assert.ok(win.includes("if ($CMakeArch -eq 'Win32') { $Args += '-DGGML_BMI2=OFF' }"));
  assert.match(linux, /ldd/);
});

test('Tauri JavaScript and Rust plugin versions stay compatible', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const pkg = JSON.parse(await read('../native-app/package.json'));
  const pairs = [
    ['@tauri-apps/plugin-fs', 'tauri-plugin-fs = "='],
    ['@tauri-apps/plugin-dialog', 'tauri-plugin-dialog = "='],
  ];
  for (const [npmName, marker] of pairs) {
    const start = cargo.indexOf(marker);
    assert.notEqual(start, -1, `Missing pinned Rust crate version for ${npmName}`);
    const valueStart = start + marker.length;
    const valueEnd = cargo.indexOf('"', valueStart);
    const rustVersion = cargo.slice(valueStart, valueEnd);
    assert.equal(pkg.dependencies[npmName], rustVersion, `${npmName} must match its Rust plugin crate version`);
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

test('desktop first launch uses the Titan LLM Studio wordmark, official logo reveal and skip control', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const styles = await read('../native-app/frontend/src/style.css');
  assert.match(frontend, /id="os-intro"/);
  assert.match(frontend, /TITAN LLM STUDIO/);
  assert.match(frontend, /titan-icon-512\.png/);
  assert.match(frontend, /id="intro-skip"/);
  assert.match(frontend, /function playDesktopBrandIntro/);
  assert.match(frontend, /titan-intro-seen/);
  assert.match(styles, /@keyframes titan-os-title/);
  assert.match(styles, /@keyframes titan-os-logo/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test('native_chat releases the runtime mutex before awaiting the local HTTP request', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const start = rust.indexOf('async fn native_chat');
  const end = rust.indexOf('\n}\n', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const command = rust.slice(start, end);
  assert.match(command, /let \(token, base_url, model_id, backend\) = \{/);
  assert.match(command, /runtime\.token\.clone\(\), runtime\.base_url\.clone\(\), runtime\.model_id\.clone\(\), runtime\.backend\.clone\(\)/);
  assert.ok(command.indexOf('let (token, base_url, model_id, backend)') < command.indexOf('.send()'));
  assert.doesNotMatch(command, /MutexGuard/);
});

test('desktop app has actual platform icon resources configured', async () => {
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  assert.ok(conf.bundle.icon.includes('icons/icon.ico'));
  assert.ok(conf.bundle.icon.includes('icons/128x128.png'));
  assert.ok(conf.bundle.icon.includes('icons/icon.png'), 'Tauri generates the 512×512 Linux icon as icons/icon.png');
  assert.ok(conf.bundle.icon.includes('icons/icon.icns'));
  assert.equal(conf.productName, 'Titan LLM Studio');
  assert.equal(conf.app.windows[0].title, 'Titan LLM Studio');
  assert.equal(conf.bundle.windows.nsis.installerIcon, 'icons/icon.ico');
  assert.equal(conf.bundle.windows.nsis.uninstallerIcon, 'icons/icon.ico');
  assert.equal(conf.bundle.windows.nsis.startMenuFolder, 'Titan LLM Studio');
});

test('website and release manifest do not publish mobile builds yet', async () => {
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.deepEqual(Object.keys(manifest.assets).sort(), ['linux-arm64', 'linux-x64', 'macos-arm64', 'macos-x64', 'windows-arm64', 'windows-x64', 'windows-x86']);
  assert.equal(manifest.assets['android-arm64'], undefined);
  const site = await read('../site/index.html');
  assert.doesNotMatch(site, /data-platform="android-arm64"/);
});


test('Cargo, Tauri and the download manifest share the same alpha version', async () => {
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  const conf = JSON.parse(await read('../native-app/src-tauri/tauri.conf.json'));
  const appPkg = JSON.parse(await read('../native-app/package.json'));
  const sitePkg = JSON.parse(await read('../package.json'));
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.match(cargo, /version = "3.0.0-alpha.8"/);
  for (const version of [conf.version, appPkg.version, sitePkg.version]) assert.equal(version, '3.0.0-alpha.8');
  assert.equal(manifest.version, '3.0.0-alpha.7', 'the public manifest stays on alpha.7 until alpha.8 installers are actually published');
  assert.equal(new URL(manifest.releaseApi).pathname.split('/').pop(), 'v' + manifest.version);
  assert.equal(conf.bundle.targets, undefined, 'per-platform workflow selects installer formats');
});


test('Windows GPU build pins a verified current Vulkan SDK installer', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const windowsScript = await read('../scripts/build-llama-runtime.ps1');
  assert.match(workflow, /\$version = '1\.4\.370\.0'/);
  assert.match(workflow, /Get-FileHash \$installer -Algorithm SHA256/);
  assert.match(workflow, /05b984f7279c82b5e4cee9db326ade1f759230fa07a37f5f1f486f158f3a4102/);
  assert.match(windowsScript, /GGML_VULKAN=ON/);
});

test('Windows x64 Vulkan build does not assume the loader lives in the SDK Bin folder', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const windowsScript = await read('../scripts/build-llama-runtime.ps1');
  assert.match(workflow, /Include\\vulkan\\vulkan\.hpp/);
  assert.doesNotMatch(workflow, /Bin\\vulkan-1\.dll"\)\) \{ throw 'Vulkan loader was not installed\.'/);
  assert.match(workflow, /System32\\vulkan-1\.dll/);
  assert.match(windowsScript, /Get-ChildItem -Path \$env:VULKAN_SDK -Filter 'vulkan-1\.dll' -File -Recurse/);
  assert.match(windowsScript, /graphics driver/);
});

test('all Linux and macOS llama runtime builds invoke the shell script through bash', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const directInvocations = workflow.split(String.fromCharCode(10)).filter(line =>
    line.includes('./scripts/build-llama-runtime.sh') && !line.includes('bash ./scripts/build-llama-runtime.sh')
  );
  assert.deepEqual(directInvocations, []);
  assert.ok(workflow.includes('run: bash ./scripts/build-llama-runtime.sh'));
  assert.ok(workflow.includes('TITAN_BACKEND=metal TITAN_RUNTIME_FILENAME=llama-server-metal LLAMA_CPP_BUILD=.build/llama-metal-build bash ./scripts/build-llama-runtime.sh'));
});

test('Linux x64 Vulkan build uses Khronos headers that match the pinned SDK', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const linuxScript = await read('../scripts/build-llama-runtime.sh');
  assert.match(workflow, /--branch vulkan-sdk-1\.4\.370\.0 https:\/\/github\.com\/KhronosGroup\/Vulkan-Headers\.git/);
  assert.match(workflow, /VULKAN_HEADERS_DIR=\$GITHUB_WORKSPACE\/\.build\/vulkan-headers/);
  assert.match(linuxScript, /-DVulkan_INCLUDE_DIR=\$VULKAN_HEADERS_DIR\/include/);
  assert.match(linuxScript, /Vulkan headers were not found under VULKAN_HEADERS_DIR/);
  assert.match(workflow, /TITAN_BACKEND=cpu .* bash \.\/scripts\/build-llama-runtime\.sh/);
  assert.match(workflow, /TITAN_BACKEND=vulkan .* bash \.\/scripts\/build-llama-runtime\.sh/);
});

test('Windows and Linux share resolved npm and Cargo lockfiles and build in locked mode', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.match(workflow, /resolve-lockfiles:/);
  assert.match(workflow, /cargo generate-lockfile/);
  assert.match(workflow, /npm install --prefix native-app --package-lock-only/);
  assert.equal((workflow.match(/name: titan-build-lockfiles/g) || []).length, 8);
  assert.equal((workflow.match(/npm ci --no-audit --no-fund/g) || []).length, 7);
  assert.match(workflow, /native-check:[\s\S]*npm install --no-audit --no-fund/);
  assert.equal((workflow.match(/-- --locked/g) || []).length, 7);
  assert.match(workflow, /libfuse2/);
});


test('download manifest accepts only absolute HTTPS release assets', async () => {
  const { safeExternalDownloadUrl } = await import('../site/download-safety.js');
  const titanAsset = 'https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v1.0.0/Titan.LLM.Studio_1.0.0_x64-setup.exe';
  assert.equal(safeExternalDownloadUrl(titanAsset), titanAsset);
  assert.equal(safeExternalDownloadUrl('https://github.com/example/titan/releases/download/v1.0.0/app.exe'), '#');
  for (const value of ['', null, 'javascript:alert(1)', 'http://example.com/file.exe', '/relative/file.exe', 'file:///etc/passwd']) {
    assert.equal(safeExternalDownloadUrl(value), '#');
  }
});


test('release publisher refuses missing installers and missing or invalid SHA-256 sidecars', async () => {
  const script = await read('../scripts/sync-release-manifest.mjs');
  assert.match(script, /Required release asset missing/);
  assert.match(script, /Missing SHA-256 sidecar/);
  assert.match(script, /Invalid SHA-256 sidecar/);
});


test('GPU offload is exposed only through a real enumerated Vulkan or Metal backend, with CPU fallback', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const workflow = await read('../.github/workflows/release.yml');
  const scripts = await read('../scripts/build-llama-runtime.sh');
  assert.match(frontend, /id="gpu-offload"/);
  assert.match(frontend, /gpuLayers:/);
  assert.match(frontend, /function getGpuOffloadDecision\(\)/);
  assert.match(frontend, /chooseGpuOffload/);
  assert.match(frontend, /gpuBackendStatus/);
  assert.match(rust, /fn gpu_runtime_binary/);
  assert.match(rust, /fn list_runtime_devices/);
  assert.match(rust, /device\.inference_supported/);
  assert.match(rust, /CPU fallback is active/);
  assert.match(workflow, /llama-server-vulkan/);
  assert.match(workflow, /llama-server-metal/);
  assert.match(scripts, /GGML_VULKAN=ON/);
  assert.match(scripts, /GGML_METAL=ON/);
});

test('Windows x86 is a distinct 32-bit Titan and llama.cpp build, not a relabelled x64 package', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const win = await read('../scripts/build-llama-runtime.ps1');
  assert.match(workflow, /windows-x86:[\s\S]*i686-pc-windows-msvc/);
  assert.match(workflow, /pattern: titan-studio-\*/);
  assert.match(workflow, /TITAN_CMAKE_ARCH: Win32/);
  assert.match(workflow, /TITAN_EXPECTED_TARGET_ARCH: x86/);
  assert.match(workflow, /_x86-setup\\.exe/);
  assert.match(workflow, /windows-x86, windows-x64/);
  assert.match(win, /'Win32' \{ 'x86' \}/);
  assert.match(win, /0x014c/);
});

test('macOS desktop targets produce distinct Intel and Apple Silicon DMGs', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.match(workflow, /macos-x64:[\s\S]*runs-on: macos-15-intel/);
  assert.match(workflow, /macos-arm64:[\s\S]*runs-on: macos-15/);
  assert.match(workflow, /tauri build --bundles dmg/);
  assert.match(workflow, /hdiutil verify/);
  assert.match(workflow, /lipo -archs/);
});

test('all native installers are generated from the official Titan desktop app icon', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.equal((workflow.match(/npx tauri icon frontend\/public\/assets\/titan-icon-512\.png/g) || []).length, 8);
  assert.doesNotMatch(workflow, /npx tauri icon \.\.\/site\/titan-mark\.png/);
  assert.match(frontend, /titan-icon-512\.png/);
});

test('Linux release checksum jobs use safe shell globs for Tauri package names', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const sync = await read('../scripts/sync-release-manifest.mjs');
  assert.equal((workflow.match(/files=\(native-app\/src-tauri\/target\/release\/bundle\/appimage\/\*\.AppImage/g) || []).length, 2);
  assert.match(workflow, /for file in "\$\{files\[@\]\}"; do sha256sum "\$file" > "\$file\.sha256"; done/);
  assert.ok(sync.includes('test: name => /_(?:amd64|x86_64)\\.AppImage$/i'));
  assert.ok(sync.includes('test: name => /_(?:aarch64|arm64)\\.AppImage$/i'));
  assert.ok(sync.includes('test: name => /_(?:amd64|x86_64)\\.deb$/i'));
  assert.ok(sync.includes('test: name => /_(?:arm64|aarch64)\\.deb$/i'));
});

test('website uses the monochrome release refresh and verified release links', async () => {
  const site = await read('../site/index.html');
  const styles = await read('../site/site.css');
  const script = await read('../site/site.js');
  assert.match(site, /class="principles-band wrap reveal"/);
  assert.match(site, /data-release-link hidden/);
  assert.match(site, /id="release-version"/);
  assert.match(styles, /--brand: #111/);
  assert.match(styles, /\.principles-band/);
  assert.match(script, /releaseVersion\.textContent/);
  assert.match(script, /isVerifiedAsset/);
});


test('desktop preview builds every platform without publishing a release', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.match(workflow, /branches: \[main, 'release\/\*\*', 'preview\/\*\*'\]/);
  assert.match(workflow, /startsWith\(github\.ref, 'refs\/heads\/preview\/'\)/);
  assert.match(workflow, /publish_release:[\s\S]*default: false[\s\S]*type: boolean/);
  const publish = workflow.slice(workflow.indexOf('  publish:'));
  assert.doesNotMatch(publish, /refs\/heads\/preview/);
  assert.match(publish, /inputs\.publish_release == true/);
  assert.match(workflow, /version="\$\(node -p 'require\("\.\/native-app\/package\.json"\)\.version'\)"/);\n  assert.match(workflow, /tag="v\$\{version\}"/);
  assert.ok(workflow.includes('tag_name: ${{ steps.release_meta.outputs.tag_name }}'));
});



test('all seven platform builds run after native-check on pull requests, without publishing a release', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const lines = workflow.split('\n');
  const buildJobs = ['resolve-lockfiles', 'windows-x86', 'windows-x64', 'windows-arm64', 'linux-x64', 'linux-arm64', 'macos-x64', 'macos-arm64'];
  for (const name of buildJobs) {
    const start = lines.findIndex(line => line === '  ' + name + ':');
    assert.notEqual(start, -1, 'Missing workflow job: ' + name);
    const next = lines.findIndex((line, index) => index > start && /^  [a-z][a-z0-9-]*:$/.test(line));
    const block = lines.slice(start, next < 0 ? undefined : next).join('\n');
    assert.match(block, /^    if: .*github\.event_name == 'pull_request'/m, name + ' must run on pull requests');
    assert.match(block, /needs: \[quality, native-check(?:, resolve-lockfiles)?\]/, name + ' must wait for native-check');
  }
  const publishStart = lines.findIndex(line => line === '  publish:');
  assert.notEqual(publishStart, -1);
  const publishBlock = lines.slice(publishStart).join('\n');
  assert.match(publishBlock, /github\.event_name == 'pull_request' && startsWith\(github\.head_ref, 'release\/alpha8-desktop-startup-null-guard-'\)/, 'only the named startup hotfix pull request may publish a GitHub Release');
});


test('main-branch manual dispatch can publish alpha.8 only with explicit approval', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  const publish = workflow.slice(workflow.indexOf('  publish:'));
  assert.match(workflow, /default: v3\.0\.0-alpha\.8/);
  assert.match(publish, /github\.event_name == 'workflow_dispatch' && inputs\.publish_release == true && github\.ref == 'refs\/heads\/main'/);
  assert.match(publish, /github\.event_name == 'pull_request' && startsWith\(github\.head_ref, 'release\/alpha8-desktop-startup-null-guard-'\)/, 'the release exception is restricted to the named startup hotfix branch');
});
