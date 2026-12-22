import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [html, css, js, logo, headers] = await Promise.all([
  read('../index.html'),
  read('../site.css'),
  read('../site.js'),
  read('../titan-mark.svg'),
  read('../_headers'),
]);

test('the website uses the official Titan brain-to-processor icon everywhere', () => {
  assert.match(html, /rel="icon" href="titan-mark\.svg" type="image\/svg\+xml"/);
  assert.match(html, /class="brand-symbol"><img src="titan-mark\.svg"/);
  assert.match(html, /class="intro-icon-card"><img src="titan-mark\.svg"/);
  assert.match(html, /class="closing-mark"><img src="titan-mark\.svg"/);
  assert.doesNotMatch(html, /titan-mark\.png/);
  assert.match(logo, /Titan LLM Studio brain-to-processor logo/);
  assert.match(logo, /data:image\/png;base64,/);
  assert.match(css, /\.brand-symbol\s*\{[^}]*background:\s*#fff/s);
  assert.match(css, /\.closing-mark\s*\{[^}]*background:\s*#fff/s);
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


test('the hero shows one focused Titan workspace preview instead of scattered stock photography', () => {
  assert.match(html, /class="preview-window"/);
  assert.match(html, /class="preview-workspace"/);
  assert.match(html, /class="preview-tool"/);
  assert.doesNotMatch(html, /images\.unsplash\.com|upload\.wikimedia\.org/);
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

test('six available platform builds are counted and Apple Silicon is shown as coming soon', async () => {
  const manifest = JSON.parse(await read('../release-manifest.json'));
  const expected = ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64'];
  assert.deepEqual(Object.keys(manifest.assets).sort(), expected.sort());
  assert.ok(js.includes("const SUPPORTED_PLATFORMS = ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64'];"));
  assert.ok(js.includes('${published}/${SUPPORTED_PLATFORMS.length} available platform builds'));
  assert.equal(manifest.assets['macos-arm64'].status, 'coming_soon');
  assert.ok(html.includes('class="platform-coming-soon" disabled aria-disabled="true"'));
  assert.ok(html.includes('data-release-state="macos-arm64">Coming soon'));
  assert.ok(html.includes('Apple Silicon ARM64 support is coming soon.'));
});
test('scroll reveals stay sharp and card hover does not make the layout jump', () => {
  assert.match(css, /\.js-motion \.reveal\{opacity:0;filter:none!important/);
  assert.match(css, /\.js-motion \.reveal\.is-visible\{opacity:1;filter:none!important/);
  assert.match(css, /\.capability:hover,\.capability-grid>\.capability:hover\{transform:none/);
});

test('website intro plays on each page load and remains visible with reduced motion enabled', () => {
  assert.match(js, /function playIntroSequence\(\)/);
  assert.match(js, /const reducedMotion = window\.matchMedia/);
  assert.match(js, /intro\.hidden = false/);
  assert.doesNotMatch(js, /if \(!intro \|\| window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\) return/);
  assert.doesNotMatch(js, /sessionStorage\.getItem\('titan-llm-studio-intro'\)/);
  assert.match(css, /\.intro-screen\.is-leaving/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});


test('editorial website copy and typography form one readable responsive system', () => {
  assert.match(html, /Your models\.<br><span>Your workspace\.<\/span>/);
  assert.match(html, /Clear support\.<br><em>No guessing\.<\/em>/);
  assert.match(html, /id="compatibility-version"/);
  assert.match(html, /Vulkan \/ Metal where supported/);
  assert.match(css, /--font-serif: "Instrument Serif"/);
  assert.match(css, /font: 400 clamp\(65px,7\.4vw,98px\)\/\.91 var\(--font-serif\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(js, /compatibilityVersion\.textContent/);
});
