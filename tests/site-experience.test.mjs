import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../site/site.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../site/site.js', import.meta.url), 'utf8');

test('mobile navigation has an accessible toggle and a real navigation panel', () => {
  assert.match(html, /id="mobile-menu-toggle"[^>]*aria-expanded="false"/);
  assert.match(html, /id="mobile-navigation"[^>]*hidden/);
  assert.match(js, /mobile-menu-toggle/);
  assert.match(js, /mobile-navigation/);
});

test('manual platform selection scrolls to the existing downloads section', () => {
  assert.match(js, /\$\('platforms'\)\.scrollIntoView/);
  assert.doesNotMatch(js, /\$\('download'\)\.scrollIntoView/);
});

test('the website does not collect browser hardware or GPU telemetry', () => {
  assert.doesNotMatch(js, /navigator\.hardwareConcurrency|navigator\.deviceMemory|WEBGL_debug_renderer_info|getContext\(['"]webgl/);
  assert.match(js, /getHighEntropyValues\(\[['"]architecture['"],\s*['"]bitness['"]\]\)/);
  assert.match(js, /This browser did not expose a reliable operating system and CPU architecture/);
  assert.match(js, /will not substitute x86, x64 or ARM64 installers/);
});

test('desktop release scope explains CPU fallback and conditional Vulkan or Metal support accurately', () => {
  assert.match(html, /CPU fallback/i);
  assert.match(html, /Windows and Linux builds use the embedded Vulkan backend; supported Apple builds use Metal/i);
  assert.doesNotMatch(html, /GPU acceleration is not included/i);
  assert.ok(html.includes('Current desktop builds are available for Windows x86, x64 and ARM64; Linux x64 and ARM64; macOS Intel; and macOS Apple Silicon ARM64.'));
  assert.doesNotMatch(html, /Apple Silicon ARM64 is coming soon/i);
  assert.match(html, /Linux 32-bit, Android and iOS are not included in this release/i);
  assert.match(html, /GGUF/i);
  assert.match(html, /id="compatibility"/);
});

test('FAQ explains the website, offline use, local files and command execution', () => {
  assert.match(html, /id="faq"/);
  assert.match(html, /Does this website run AI\?/i);
  assert.match(html, /Can Titan run terminal commands\?/i);
  assert.match(html, /Can I use Titan offline\?/i);
});

test('content text remains readable on mobile rather than shrinking to single-digit pixels', () => {
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*\.capability>p, \.wide-capability-copy>p \{ font-size: 14px;/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*\.workflow-step p \{ font-size: 13px;/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*\.privacy-detail p \{ font-size: 12px;/);
});

test('internal navigation links all resolve and IDs are unique', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size, 'duplicate HTML id found');
  const targets = new Set(ids);
  const hrefs = [...html.matchAll(/href="#([^" ]+)"/g)].map(m => m[1]);
  const missing = hrefs.filter(href => !targets.has(href));
  assert.deepEqual(missing, [], `missing internal link targets: ${missing.join(', ')}`);
});


test('mobile navigation can be dismissed with Escape and after choosing a link', () => {
  assert.match(js, /event\.key === 'Escape'[\s\S]*close\(\)/);
  assert.match(js, /panel\.querySelectorAll\('a'\)\.forEach\(link => link\.addEventListener\('click', close\)\)/);
});

test('published downloads require both a safe URL and a valid SHA-256 digest', () => {
  assert.match(js, /function isVerifiedAsset\(asset\)/);
  assert.match(js, /asset\?\.status === 'published'[\s\S]*SHA256_PATTERN\.test/);
});

test('page has useful social preview metadata, brand intro and explains unknown hardware requirements', () => {
  assert.match(html, /property="og:title"/);
  assert.match(html, /id="intro-screen"/);
  assert.match(html, /Titan LLM Studio/);
  assert.match(js, /playIntroSequence/);
  assert.match(css, /@keyframes titan-intro-title/);
  assert.match(css, /@keyframes titan-intro-icon/);
  assert.match(html, /class="hero-photo motion-scene"/);
  assert.match(html, /class="capability-photo motion-scene"/);
  assert.ok(!html.includes('images.unsplash.com'), 'only the credited Wikimedia Commons photographs are used; no uncredited stock image is loaded');
  assert.ok(html.includes('upload.wikimedia.org'));
  assert.ok(html.includes('RGB_desktop_computer_setup_with_keyboard_and_monitor.jpg'));
  assert.ok(html.includes('Computer_Motherboard_Closeup.jpg'));
  assert.doesNotMatch(html, /class=\"preview-window|class=\"mini-tree|class=\"runtime-diagram|class=\"change-preview/);
  assert.match(html, /name="twitter:card"/);
  assert.match(html, /Minimum hardware requirements/);
  assert.match(html, /property="og:image"/);
  assert.match(html, /content="https:\/\/titan-llm-studio\.pages\.dev\/social-preview\.png"/);
  assert.match(html, /data-repository-link/);
  assert.match(html, /data-release-link/);
  assert.match(html, /data-changelog-link/);
  assert.match(html, /downloadable only after the matching installer and SHA-256 file are published/i);
});


test('website delivery headers block objects, inline scripts and cross-origin API calls', async () => {
  const headers = await readFile(new URL('../site/_headers', import.meta.url), 'utf8');
  assert.match(headers, /object-src 'none'/);
  assert.match(headers, /script-src 'self'/);
  assert.match(headers, /connect-src 'self'/);
  assert.ok(headers.includes("https://thumb.wikimedia.org"));
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /<script(?![^>]*src=)[^>]*>/i);
});

test('alternate installer formats require a published HTTPS URL and a valid SHA-256 digest', () => {
  assert.match(js, /const ready = alternates\.filter\(isVerifiedAsset\)/);
});


test('website uses continuous, visibility-aware tween motion and never renders fake app mockups', async () => {
  const motion = await readFile(new URL('../site/motion.js', import.meta.url), 'utf8');
  const motionCss = await readFile(new URL('../site/motion.css', import.meta.url), 'utf8');

  assert.match(html, /href="motion\.css"/);
  assert.match(js, /import ['"]\.\/motion\.js['"]/);
  assert.match(html, /class="intro-art motion-scene"/);
  assert.match(html, /class="workflow-list motion-scene"/);
  assert.match(motion, /IntersectionObserver/);
  assert.match(motion, /\.animate\(/);
  assert.match(motion, /iterations:\s*Infinity/);
  assert.match(motion, /direction:\s*['"]alternate['"]/);
  assert.match(motion, /prefers-reduced-motion/);
  assert.match(motion, /visibilitychange/);
  assert.match(motionCss, /@keyframes titan-/);
  assert.match(motionCss, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(html, /class="(?:app-frame|mini-tree|runtime-diagram|change-preview|effort-line|capability-art)(?:\s|")/);
});

test('website hero and introduction use restrained visible monochrome motion', async () => {
  const premium = await readFile(new URL('../site/premium.css', import.meta.url), 'utf8');
  assert.match(premium, /\.hero-photo-scan\s*\{[\s\S]*animation:titan-site-scan/);
  assert.match(premium, /@keyframes titan-site-scan/);
  assert.match(premium, /\.intro-orbit-one\s*\{\s*animation:titan-site-orbit/);
  assert.match(premium, /prefers-reduced-motion:\s*reduce/);
});

test('responsive hero scan uses its container height rather than a fixed pixel travel distance', async () => {
  const premium = await readFile(new URL('../site/premium.css', import.meta.url), 'utf8');
  assert.match(premium, /@keyframes titan-site-scan\s*\{[^}]*top:\s*100%/);
});

