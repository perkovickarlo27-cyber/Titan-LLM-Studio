import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [html, css, js, logoPng, headers, brandCss] = await Promise.all([
  read('../index.html'),
  read('../site.css'),
  read('../site.js'),
  readFile(new URL('../titan-mark.png', import.meta.url)),
  read('../_headers'),
  read('../brand-refresh.css'),
]);

test('the Titan brand mark stays intact and product panels use real licensed photographs', () => {
  assert.match(html, /rel="icon" href="titan-mark\.png" type="image\/png"/);
  assert.match(html, /class="brand-symbol"><img src="titan-mark\.png"/);
  assert.match(html, /class="closing-mark"><img src="titan-mark\.png"/);
  for (const file of ['RGB_desktop_computer_setup_with_keyboard_and_monitor.jpg','Modern_office_workspace_featuring_a_computer.jpg','Computer_Motherboard_Closeup.jpg','Coding_Shots_Annual_Plan_high_res-5.jpg','Micha%C5%82_Fr%C4%85ckowiak_-_Office_computers.jpg']) assert.ok(html.includes(file), 'missing real photo: ' + file);
  assert.match(html, /class="hero-photo motion-scene"/);
  assert.match(html, /class="capability-photo motion-scene"/);
  assert.doesNotMatch(html, /class="preview-window|class="preview-workspace|class="mini-tree|class="runtime-diagram|class="change-preview|class="effort-visual/);
  assert.deepEqual([...logoPng.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.match(css, /\.capability-photo img\s*\{[^}]*object-fit:\s*cover/s);
  assert.match(css, /\.intro-device\s*\{[^}]*object-fit:\s*cover/s);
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


test('the hero uses a real workstation photograph and identifies it as contextual photography', async () => {
  assert.match(html, /class="hero-photo motion-scene"/);
  assert.match(html, /RGB_desktop_computer_setup_with_keyboard_and_monitor\.jpg/);
  assert.match(html, /Real workstation photography/);
  assert.match(html, /not screenshots of the Titan application/);
  assert.match(html, /Modern_office_workspace_featuring_a_computer\.jpg/);
  assert.match(html, /Computer_Motherboard_Closeup\.jpg/);
  assert.doesNotMatch(html, /class="preview-window|class="preview-workspace|Illustrative workspace preview/);
  assert.doesNotMatch(html, /images\.unsplash\.com/);
  assert.match(html, /loads fonts from Google Fonts and real workstation and hardware photographs from Wikimedia Commons/);
  assert.doesNotMatch(await read('../IMAGE-CREDITS.md'), /unsplash\.com/i);
  assert.match(css, /@keyframes titan-photo-sweep/);
  assert.ok(headers.includes("https://thumb.wikimedia.org"));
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
  assert.match(css, /@keyframes titan-ribbon-travel/);
  assert.match(css, /@keyframes titan-product-hover/);
  assert.match(css, /@keyframes titan-photo-drift/);
  assert.match(css, /@keyframes titan-photo-sweep/);
  assert.match(css, /@keyframes titan-intro-orbit/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.capability-art img[\s\S]*animation:\s*none !important/);
});
test('seven platform builds include Apple Silicon and the manifest gates unverified downloads', async () => {
  const manifest = JSON.parse(await read('../release-manifest.json'));
  const expected = ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64'];
  assert.deepEqual(Object.keys(manifest.assets).sort(), expected.sort());
  assert.ok(js.includes("'macos-arm64'"));
  assert.ok(js.includes('${published}/${SUPPORTED_PLATFORMS.length} available platform builds'));
  const appleSilicon = manifest.assets['macos-arm64'];
  assert.ok(['published', 'not-published'].includes(appleSilicon.status));
  if (appleSilicon.status === 'published') {
    assert.match(appleSilicon.url, /^https:\/\//);
    assert.match(appleSilicon.sha256, /^[a-f0-9]{64}$/);
  } else {
    assert.equal(appleSilicon.url, '');
    assert.equal(appleSilicon.sha256, '');
  }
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
  assert.match(html, /class="intro-device motion-image"/);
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
  assert.match(html, /Windows and Linux builds use the embedded Vulkan backend; supported Apple builds use Metal\./);
  assert.match(html, /automatically falls back to CPU in Auto mode when GPU allocation fails/);
  assert.match(html, /macOS Apple Silicon/);
  assert.match(html, /data-release-state="macos-arm64"/);
  assert.doesNotMatch(html, /Clear support\.<br><em>No guessing/);
  assert.match(css, /--font-serif: "Instrument Serif"/);
  assert.match(css, /font: 400 clamp\(65px,7\.4vw,98px\)\/\.91 var\(--font-serif\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(js, /compatibilityVersion\.textContent/);
});


test('the website does not show a stale alpha.6 release fallback and accurately describes permission-gated project tasks',()=>{
  assert.equal(html.includes('v3.0.0-alpha.6'),false);
  assert.match(html,/Checking published installers/);
  assert.match(html, /Project-specific tasks are fixed, permission-gated actions/);
  assert.match(html, /does not expose a general-purpose terminal or arbitrary shell access to the model/);
  assert.match(html, /running a task still executes project code under your user account/);
});

test('site describes the embedded model engine and stays visually monochrome', () => {
  assert.match(html, /href="brand-refresh\.css"/);
  assert.match(html, /without a separate model-server process/);
  assert.match(html, /embedded llama\.cpp engine/);
  assert.match(html, /local inference HTTP port/);
  assert.match(html, /In Auto mode, a model that cannot allocate on the GPU is retried with CPU inference/);
  assert.match(brandCss, /--brand:#171717/);
  assert.match(brandCss, /background:#171717!important/);
  assert.match(brandCss, /prefers-reduced-motion:reduce/);
  assert.match(html, /class="brand-symbol"><img src="titan-mark\.png"/);
});
