import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [main, desktopBase, desktopTokens, rust, website, websiteTokens] = await Promise.all([
  read('../native-app/frontend/src/main.js'),
  read('../native-app/frontend/src/style.css'),
  read('../native-app/frontend/src/premium-monochrome.css'),
  read('../native-app/src-tauri/src/lib.rs'),
  read('../site/index.html'),
  read('../site/premium.css')
]);

test('desktop Settings include a working standard MCP server configuration workspace', () => {
  assert.match(main, /data-settings-tab="mcp"/);
  assert.match(main, /data-settings-panel="mcp"/);
  assert.match(main, /id="mcp-config-json"/);
  assert.match(main, /id="mcp-save-config"/);
  assert.match(main, /id="mcp-connect-all"/);
  assert.match(main, /id="mcp-server-list"/);
  assert.match(main, /mcp_connect_server/);
  assert.match(main, /mcp_disconnect_server/);
  assert.match(main, /buildAgentToolDefinitions/);
  assert.match(main, /MCP tool call requires your confirmation/);
});

test('local GGUF discovery automatically scans Downloads and common model folders safely', () => {
  assert.match(rust, /fn default_model_search_roots/);
  assert.match(rust, /"Downloads"/);
  assert.match(rust, /XDG_DOWNLOAD_DIR/);
  assert.match(rust, /"Documents\/Models"/);
  assert.ok(main.includes('Searching Downloads, Documents, Desktop, OneDrive, AI model folders and local model caches'));
});

test('desktop intro contains a purposeful animated emblem scene rather than animated copy alone', () => {
  assert.match(main, /os-intro-emblem/);
  assert.match(main, /os-intro-orbit/);
  assert.match(main, /os-intro-scan/);
  assert.match(desktopTokens, /@keyframes titan-intro-orbit/);
  assert.match(desktopTokens, /@keyframes titan-intro-scan/);
  assert.match(desktopTokens, /@keyframes titan-intro-mark/);
});

test('desktop uses the final grayscale design layer after all legacy stylesheets', () => {
  assert.match(main, /import '\.\/premium-monochrome\.css'/);
  assert.match(desktopTokens, /--titan-black:\s*#080808/i);
  assert.match(desktopTokens, /--titan-white:\s*#f7f7f5/i);
  assert.match(desktopTokens, /body\[data-theme="dark"\][\s\S]*--bg:[^;]+#0[0-9a-f]{5}/i);
  assert.match(desktopTokens, /@media\s*\(max-width:\s*760px\)/);
  assert.match(desktopTokens, /@media\s*\(max-width:\s*540px\)/);
});

test('website loads a final monochrome design layer with readable copy and controlled spacing', () => {
  assert.match(website, /href="premium\.css"/);
  assert.match(websiteTokens, /--brand:\s*#111111/i);
  assert.match(websiteTokens, /--ink:\s*#171717/i);
  assert.match(websiteTokens, /font-size:\s*15px/);
  assert.match(websiteTokens, /\.hero\s*\{/);
  assert.match(websiteTokens, /@media\s*\(max-width:\s*760px\)/);
  assert.match(websiteTokens, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(websiteTokens, /#5267e8|#536bff|#9b83ed|#edf0ff/i);
});

test('the existing desktop and website source files have no duplicate MCP or browser settings controls', () => {
  const duplicateBrowserRows = main.match(/id="cu-browser-allowed-domains"/g) || [];
  assert.equal(duplicateBrowserRows.length, 1);
  assert.match(main, /embedded llama\.cpp runtime/);
  assert.doesNotMatch(main, /current Alpha\.8 inference binary/i);
  assert.match(desktopBase, /prefers-reduced-motion:reduce/);
});

test('local model discovery supplements home-relative folders with the OS-resolved Downloads folder', () => {
  assert.match(rust, /app\.path\(\)\.download_dir\(\)/);
  assert.match(rust, /add_model_search_root\(&mut roots, downloads, "Downloads"\)/);
  assert.match(rust, /OneDriveConsumer/);
  assert.match(rust, /known_download_root_tests/);
});

test('MCP configuration gives immediate validation, practical starter templates and explicit transport scope', () => {
  assert.match(main, /id="mcp-json-validation"/);
  assert.match(main, /id="mcp-template-filesystem"/);
  assert.match(main, /id="mcp-template-github"/);
  assert.match(main, /function updateMcpJsonValidation\(/);
  assert.match(main, /function applyMcpTemplate\(/);
  assert.match(main, /remote MCP URL transports are not available yet/);
  assert.match(main, /values are stored as plain text in local app data/);
  assert.match(main, /ghcr\.io\/github\/github-mcp-server/);
  assert.match(main, /command:windows\?'cmd':'npx'/);
  assert.match(main, /\['\/c','npx','-y','@modelcontextprotocol\/server-filesystem'/);
});

test('final desktop layer neutralizes remaining hard-coded legacy accent controls and follows theme color scheme', () => {
  assert.match(desktopTokens, /\.nav:hover,\.nav\.active\s*\{[^}]*background:var\(--surface-muted\)[^}]*color:var\(--ink\)/);
  assert.match(desktopTokens, /\.local-badge\s*\{[^}]*background:var\(--surface-muted\)[^}]*color:var\(--ink-soft\)/);
  assert.match(desktopTokens, /\.message-text pre\s*\{[^}]*background:#111[^}]*color:#f0f0ec/);
  assert.match(main, /document\.documentElement\.style\.colorScheme=state\.theme==='dark'\?'dark':'light'/);
});

test('dark desktop theme overrides legacy navy panels, nav, badges and secondary controls', () => {
  assert.match(desktopTokens, /body\[data-theme="dark"\] \.main,body\[data-theme="dark"\] \.view\s*\{[^}]*background:var\(--bg\) !important/);
  assert.match(desktopTokens, /body\[data-theme="dark"\] \.dashboard-primary\s*\{[^}]*background:var\(--surface-muted\) !important/);
  assert.match(desktopTokens, /body\[data-theme="dark"\] \.button\.secondary,body\[data-theme="dark"\] \.mini-tool/);
  assert.match(desktopTokens, /body\[data-theme="dark"\] \.dashboard-visual-tag/);
});

test('GGUF discovery covers system Desktop/Documents and OneDrive folders with a larger bounded recursive scan', () => {
  assert.match(rust, /app\.path\(\)\.desktop_dir\(\)/);
  assert.match(rust, /add_model_search_root\(&mut roots, documents\.clone\(\), "Documents"\)/);
  assert.match(rust, /"OneDrive \/ Documents"/);
  assert.match(rust, /"OneDrive \/ Desktop"/);
  assert.match(rust, /MAX_GGUF_SCAN_ENTRIES_PER_ROOT:\s*usize\s*=\s*20_000/);
  assert.match(rust, /recursive_scan_finds_a_valid_gguf_below_a_downloads_subfolder/);
});

test('dashboard visual grid, orbit rings and status indicators use neutral surfaces in both themes', () => {
  assert.match(desktopTokens, /\.dashboard-visual-grid\s*\{[\s\S]*rgba\(0,0,0/);
  assert.match(desktopTokens, /body\[data-theme="dark"\] \.dashboard-visual-grid\s*\{[\s\S]*rgba\(255,255,255/);
  assert.match(desktopTokens, /\.dashboard-heading-status i,\.dashboard-proof i\s*\{[^}]*background:var\(--ink\)/);
  assert.match(desktopTokens, /\.workspace-capabilities i\s*\{[^}]*background:transparent/);
});

