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


test('the website uses credited web-sourced photography rather than generated hero artwork', async () => {
  assert.match(html, /images\.unsplash\.com\/photo-1603025832572-c5ba1fb6be8b/);
  assert.match(html, /unsplash\.com\/license/);
  assert.match(html, /commons\.wikimedia\.org\/wiki\/File\/Cpu_1\.jpg/);
  assert.match(await read('../IMAGE-CREDITS.md'), /Unsplash License/);
});

test('the website has multiple purposeful image, hover and staggered motion interactions', () => {
  assert.match(css, /@keyframes titan-photo-float/);
  assert.match(css, /@keyframes titan-meter-grow/);
  assert.match(css, /@keyframes titan-capability-in/);
  assert.match(css, /\.capability-grid > \.capability:hover/);
  assert.match(css, /--reveal-delay/);
  assert.match(js, /item\.style\.setProperty\('--reveal-delay'/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
