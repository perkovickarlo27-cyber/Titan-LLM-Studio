import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

const [rust, frontend, desktopHtml, baseDesktopCss, desktopCss, website, baseWebsiteCss, websiteCss, readme, architecture] = await Promise.all([
  read('../native-app/src-tauri/src/lib.rs'),
  read('../native-app/frontend/src/main.js'),
  read('../native-app/frontend/index.html'),
  read('../native-app/frontend/src/style.css'),
  read('../native-app/frontend/src/titan-identity.css'),
  read('../site/index.html'),
  read('../site/site.css'),
  read('../site/identity.css'),
  read('../README.md'),
  read('../docs/ARCHITECTURE.md'),
]);

test('Titan source, UI copy and architecture contain no legacy model-manager integration', () => {
  const source = [rust, frontend, website, readme, architecture].join('\n').toLowerCase();
  const legacyName = String.fromCharCode(111, 108, 108, 97, 109, 97);
  assert.equal(source.includes(legacyName), false);
  assert.doesNotMatch(rust, /external_runtime_spec|discover_local_runtimes|connect_external_runtime/);
});

test('Windows child processes are hidden and GPU launch is gated by a dependency preflight', () => {
  assert.match(rust, /CREATE_NO_WINDOW/);
  assert.match(rust, /configure_hidden_command/);
  assert.match(rust, /preflight_runtime/);
  assert.match(rust, /libssl-3-x64\.dll/);
  assert.match(rust, /libcrypto-3-x64\.dll/);
});

test('hardware values are normalized before entering the desktop header and dashboard', () => {
  assert.match(frontend, /function formatBytes\(/);
  assert.match(frontend, /function hardwareLabel\(/);
  assert.match(frontend, /bytes\(h\.totalMemoryBytes\)/);
  assert.doesNotMatch(frontend, /Scanning hardware…/);
  assert.doesNotMatch(frontend, /'Not available'/);
});

test('Tauri camelCase contracts are normalized once before the desktop uses telemetry and models', () => {
  assert.match(frontend, /function normalizeHardwareProfile\(/);
  assert.match(frontend, /state\.hardware=normalizeHardwareProfile\(/);
  assert.match(frontend, /function normalizeInstalledModel\(/);
  assert.match(frontend, /state\.models=\(await invoke\('list_models'\)\)\.map\(normalizeInstalledModel\)/);
  assert.match(frontend, /h\.cpuName/);
  assert.match(frontend, /h\.totalMemoryBytes/);
  assert.match(frontend, /h\.gpuDevices/);
  assert.match(frontend, /result\.modelName/);
  assert.match(frontend, /result\.startupMs/);
});

test('desktop exposes Titan Core restart and in-app runtime logs without a terminal window', () => {
  assert.match(rust, /fn read_runtime_logs\(/);
  assert.match(rust, /\.join\("logs"\)\.join\("llama-server\.log"\)/);
  assert.match(frontend, /id="restart-runtime-sidebar"/);
  assert.match(frontend, /id="runtime-logs-open"/);
  assert.match(frontend, /invoke\('read_runtime_logs'\)/);
  assert.match(frontend, /function restartRuntime/);
  assert.match(frontend, /function openRuntimeLogs/);
  assert.match(frontend, /id="runtime-log-overlay"/);
});

test('website offers a persistent Titan-native dark theme without copying Claude branding', () => {
  assert.match(website, /id="site-theme-toggle"/);
  assert.match(website, /identity\.css/);
  assert.match(websiteCss, /body\[data-theme="dark"\]/);
  assert.match(websiteCss, /--titan-canvas:#1c1c1c/i);
  assert.match(websiteCss, /--titan-accent:#f2f2f2/i);
  assert.match(websiteCss, /\.site-theme-toggle/);
  assert.doesNotMatch(websiteCss, /anthropic-sans|anthropic-serif/i);
});

test('Titan Memory is persisted by the native layer and exposes search, categories, edit and delete', () => {
  assert.match(rust, /struct MemoryEntry/);
  assert.match(rust, /fn list_memory\(/);
  assert.match(rust, /fn save_memory\(/);
  assert.match(rust, /fn delete_memory\(/);
  assert.match(frontend, /invoke\('list_memory'\)/);
  assert.match(frontend, /invoke\('save_memory'/);
  assert.match(frontend, /invoke\('delete_memory'/);
  assert.match(frontend, /id="memory-search"/);
  assert.match(frontend, /id="memory-category-filter"/);
  assert.match(frontend, /data-save-memory=/);
});

test('benchmark reports measured TTFT, token rate and sampled peak RAM without inventing VRAM peaks', () => {
  assert.match(rust, /titanMetrics/);
  assert.match(rust, /timeToFirstTokenMs/);
  assert.match(rust, /tokensPerSecond/);
  assert.match(rust, /fn get_memory_snapshot\(/);
  assert.match(frontend, /get_memory_snapshot/);
  assert.match(frontend, /Peak system RAM during request/);
  assert.match(frontend, /VRAM peak telemetry is not exposed by the active driver/);
});

test('desktop uses Titan-specific semantic tokens for light and dark themes', () => {
  assert.match(desktopCss, /--titan-canvas:\s*#fafafa/i);
  assert.match(desktopCss, /--titan-sidebar:\s*#f3f3f3/i);
  assert.match(desktopCss, /--titan-accent:\s*#242424/i);
  assert.match(desktopCss, /body\[data-theme="dark"\]/);
  assert.match(desktopCss, /--titan-canvas:\s*#1c1c1c/i);
  assert.doesNotMatch(desktopCss, /anthropic-sans|anthropic-serif/i);
});

test('website uses the same Titan design language while keeping its own original product layout', () => {
  assert.match(website, /identity\.css/);
  assert.match(websiteCss, /--titan-canvas:\s*#fafafa/i);
  assert.match(websiteCss, /--titan-accent:\s*#242424/i);
  assert.match(websiteCss, /\.hero-copy/);
  assert.match(websiteCss, /\.product-stage/);
  assert.match(websiteCss, /\.download-card/);
  assert.doesNotMatch(websiteCss, /anthropic-sans|anthropic-serif/i);
});


test('Titan keeps every desktop and website stylesheet strictly monochrome in light and dark themes', () => {
  const styles = baseDesktopCss + '\n' + desktopCss + '\n' + baseWebsiteCss + '\n' + websiteCss;
  const hexColors = [...styles.matchAll(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi)].map(([value]) => value);
  const coloredHex = hexColors.filter(value => {
    const hex = value.slice(1);
    const short = hex.length === 3 || hex.length === 4;
    const channels = [0, 1, 2].map(index => short ? hex[index] : hex.slice(index * 2, index * 2 + 2));
    return channels.some(channel => channel !== channels[0]);
  });
  const rgbColors = [...styles.matchAll(/rgba?\(\s*(\d+)(?:\s*,\s*|\s+)(\d+)(?:\s*,\s*|\s+)(\d+)/gi)];
  const coloredRgb = rgbColors.filter(([, red, green, blue]) => red !== green || green !== blue).map(match => match[0]);
  assert.deepEqual([...new Set(coloredHex)], [], 'all short, long and alpha hex colors should be grayscale');
  assert.deepEqual([...new Set(coloredRgb)], [], 'all explicit RGB colors should be grayscale');
  assert.match(desktopCss, /body\[data-theme="dark"\] \.button\.primary[^}]*color:\s*#171717/i);
  assert.match(websiteCss, /body\[data-theme="dark"\] \.header-cta[^}]*color:\s*#171717/i);
  assert.match(desktopHtml, /name="theme-color" content="#fafafa"/i);
  assert.match(website, /name="theme-color" content="#fafafa"/i);
});
