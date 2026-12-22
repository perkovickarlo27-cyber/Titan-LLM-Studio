import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [html, css, js, logoPng, headers] = await Promise.all([
  read('../index.html'),
  read('../site.css'),
  read('../site.js'),
  readFile(new URL('../titan-mark.png', import.meta.url)),
  read('../_headers'),
]);

test('the brand mark and decorative artwork use real transparent PNG files', () => {
  assert.match(html, /rel="icon" href="titan-mark\.png" type="image\/png"/);
  assert.match(html, /class="brand-symbol"><img src="titan-mark\.png"/);
  assert.match(html, /class="closing-mark"><img src="titan-mark\.png"/);
  assert.match(html, /class="intro-device" src="https:\/\/upload\.wikimedia\.org/);
  assert.match(html, /class="capability-art capability-art-laptop"><img src="https:\/\/upload\.wikimedia\.org/);
  assert.match(html, /class="capability-art capability-art-chip"><img src="https:\/\/upload\.wikimedia\.org/);
  assert.doesNotMatch(html, /class="capability-icon|class="workflow-icon|class="privacy-lock/);
  assert.deepEqual([...logoPng.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(logoPng.includes(Buffer.from('tRNS')), 'the Titan PNG mark retains its transparent palette');
  assert.match(css, /\.capability-art img\s*\{[^}]*object-fit:\s*contain/s);
  assert.match(css, /\.intro-device\s*\{[^}]*filter:[^}]*drop-shadow/s);
});

test('the scroll progress indicator is accessible and updates without blocking scrolling', () => {
  assert.match(html, /id="scroll-progress" aria-hidden="true"/);
  assert.match(js, /function setupScrollProgress\(\)/);
  assert.match(js, /window\.addEventListener\('scroll', schedule, \{ passive: true \}\)/);
  assert.match(js, /window\.requestAnimationFrame\(update\)/);
  assert.match(css, /\.scroll-progress\s*\{[^}]*position:\s*fixed/s);
});

test('the new motion has reduced-motion support', () => {
  assert.match(css, /@keyframes titan-hero-float/);
  assert.match(css, /@keyframes titan-status-pulse/);
  assert.match(css, /@keyframes titan-orbit/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(js, /prefers-reduced-motion/);
});


test('section navigation tracks the visible area and includes accessible current-state styling', () => {
  assert.match(js, /function setupSectionNavigation\(\)/);
  assert.match(js, /new IntersectionObserver\(entries =>/);
  assert.match(js, /setAttribute\('aria-current', 'location'\)/);
  assert.match(js, /setupSectionNavigation\(\);/);
  assert.match(css, /\.main-nav a\[aria-current="location"\]/);
  assert.match(css, /\.mobile-nav a\[aria-current="location"\]/);
});

test('public installers still require a safe HTTPS URL and SHA-256 checksum', () => {
  assert.match(js, /function isVerifiedAsset\(asset\)/);
  assert.match(js, /asset\?\.status === 'published'[\s\S]*SHA256_PATTERN\.test/);
});

test('the website keeps strict static-site security headers', () => {
  assert.match(headers, /object-src 'none'/);
  assert.match(headers, /script-src 'self'/);
  assert.match(headers, /connect-src 'self'/);
  assert.match(html, /<script type="module" src="site\.js"><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)[^>]*>/i);
});


test('the hero pairs a focused Titan workspace preview with licensed transparent product PNGs', async () => {
  assert.match(html, /class="preview-window"/);
  assert.match(html, /class="preview-workspace"/);
  assert.match(html, /class="preview-tool"/);
  assert.match(html, /MacBook_Pro_transparency\.png/);
  assert.match(html, /AMD_Phenom_die\.png/);
  assert.match(html, /Computer_monitor_remix_transparent\.png/);
  assert.doesNotMatch(html, /images\.unsplash\.com/);
  assert.match(html, /Illustrative workspace preview — not a captured screenshot/);
  assert.match(html, /loads fonts from Google Fonts and transparent PNG product images from Wikimedia Commons/);
  assert.doesNotMatch(css, /images\.unsplash\.com/);
  assert.doesNotMatch(await read('../IMAGE-CREDITS.md'), /unsplash\.com/i);
  assert.doesNotMatch(headers, /images\.unsplash\.com/);
});

test('the website has multiple purposeful image, hover and staggered motion interactions', () => {
  assert.match(css, /@keyframes titan-photo-float/);
  assert.match(css, /@keyframes titan-meter-grow/);
  assert.match(css, /@keyframes titan-capability-in/);
  assert.match(css, /\.capability-grid>\.capability:hover/);
  assert.match(css, /--reveal-delay/);
  assert.match(js, /item\.style\.setProperty\('--reveal-delay'/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('always-on product motion is subtle and automatically disabled for reduced-motion users', () => {
  assert.match(css, /@keyframes titan-cutout-float/);
  assert.match(css, /@keyframes titan-product-hover/);
  assert.match(css, /@keyframes titan-preview-float/);
  assert.match(css, /@keyframes titan-workflow-scan/);
  assert.match(css, /@keyframes titan-intro-orbit/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.capability-art img[\s\S]*animation:\s*none !important/);
});
test('seven platform builds are counted and Apple Silicon is published from the manifest', async () => {
  const manifest = JSON.parse(await read('../release-manifest.json'));
  const expected = ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64'];
  assert.deepEqual(Object.keys(manifest.assets).sort(), expected.sort());
  assert.ok(js.includes("'macos-arm64'"));
  assert.ok(js.includes('${published}/${SUPPORTED_PLATFORMS.length} available platform builds'));
  assert.equal(manifest.assets['macos-arm64'].status, 'published');
  assert.ok(html.includes('data-platform="macos-arm64"'));
  assert.ok(html.includes('data-release-state="macos-arm64">Checking…'));
  assert.doesNotMatch(js, /Coming soon/);
  assert.doesNotMatch(html, /Apple Silicon ARM64 is coming soon/i);
});
test('scroll reveals stay sharp and card hover does not make the layout jump', () => {
  assert.match(css, /\.js-motion \.reveal\{opacity:0;filter:none!important/);
  assert.match(css, /\.js-motion \.reveal\.is-visible\{opacity:1;filter:none!important/);
  assert.match(css, /\.capability:hover,\.capability-grid>\.capability:hover\{transform:none/);
});

test('the cinematic intro is accessible, skippable, replayed on each page load and respects reduced motion', () => {
  assert.match(html, /id="intro-screen" role="dialog" aria-modal="true"/);
  assert.match(html, /id="intro-skip"/);
  assert.match(html, /class="intro-device"/);
  assert.match(html, /class="intro-progress"/);
  assert.match(js, /function playIntroSequence\(\)/);
  assert.match(js, /const reducedMotion = window\.matchMedia/);
  assert.match(js, /intro\.hidden = false/);
  assert.match(js, /intro\.setAttribute\('aria-hidden', 'false'\)/);
  assert.match(js, /skip\?\.addEventListener\('click', closeIntro/);
  assert.match(js, /event\.key === 'Escape'/);
  assert.doesNotMatch(js, /sessionStorage\.getItem\('titan-llm-studio-intro'\)/);
  assert.match(css, /\.intro-screen\.is-leaving/);
  assert.match(css, /@keyframes titan-intro-device/);
  assert.match(css, /@keyframes titan-intro-progress/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});


test('product copy is specific, readable and preserves accurate runtime claims', () => {
  assert.match(html, /Local AI\.<br><span>Real work\.<\/span>/);
  assert.match(html, /Your project, not your whole drive\./);
  assert.match(html, /Stay in control of project changes\./);
  assert.match(html, /role="dialog"/);
  assert.match(html, /id="compatibility-version"/);
  assert.match(html, /Vulkan or Metal only when/);
  assert.match(html, /macOS Apple Silicon/);
  assert.match(html, /data-release-state="macos-arm64"/);
  assert.doesNotMatch(html, /Clear support\.<br><em>No guessing/);
  assert.match(css, /--font-serif: "Instrument Serif"/);
  assert.match(css, /font: 400 clamp\(65px,7\.4vw,98px\)\/\.91 var\(--font-serif\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(js, /compatibilityVersion\.textContent/);
});


test('the website does not show a stale alpha.6 release fallback and describes fixed tasks without claiming a shell',()=>{
  assert.equal(html.includes('v3.0.0-alpha.6'),false);
  assert.match(html,/Checking published installers/);
  assert.ok(html.includes('three fixed project tasks (Node tests, Cargo check and Cargo library tests)'));
  assert.match(html,/not an OS sandbox/);
  assert.match(html,/do not accept arbitrary shell commands/);
});
