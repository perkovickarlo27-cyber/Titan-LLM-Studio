import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, copyFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { platformFromHints, platformLabels } from '../site/platform-detect.js';

const read = async path => readFile(new URL(path, import.meta.url), 'utf8');

test('detects native OS and CPU architecture without mapping ARM or 32-bit x86 to x64', () => {
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'x86', bitness: '64' }), 'windows-x64');
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'arm', bitness: '64' }), 'windows-arm64');
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'x86', bitness: '32' }), 'windows-x86');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'arm', bitness: '64' }), 'linux-arm64');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'arm', bitness: '32' }), 'linux-armhf');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'x86', bitness: '32' }), 'linux-x86');
  assert.equal(platformFromHints({ platform: 'macOS', architecture: 'arm', bitness: '64' }), 'macos-arm64');
  assert.equal(platformFromHints({ platform: 'macOS', architecture: 'x86', bitness: '64' }), 'macos-x64');
});

test('recognizes architecture from reliable user-agent fallbacks and stays unknown when ambiguous', () => {
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0; ARM64'), 'windows-arm64');
  assert.equal(platformFromHints({ platform: 'Linux' }, 'X11; Linux aarch64'), 'linux-arm64');
  assert.equal(platformFromHints({ platform: 'Linux' }, 'X11; Linux i686'), 'linux-x86');
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0'), 'windows-unknown');
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0; Win32; x86'), 'windows-x86');
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0; Win32'), 'windows-unknown');
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0; WOW64'), 'windows-x64');
});

test('only actual CI targets are described as release-supported', () => {
  for (const key of ['windows-x86', 'windows-x64', 'windows-arm64', 'linux-x64', 'linux-arm64', 'macos-x64', 'macos-arm64']) assert.ok(platformLabels[key]);
  assert.ok(platformLabels['windows-x86']);
  assert.ok(platformLabels['linux-x86']);
  assert.ok(platformLabels['linux-armhf']);
});

test('release manifest includes Windows, Linux and macOS CPU targets', async () => {
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  assert.deepEqual(Object.keys(manifest.assets).sort(), ['linux-arm64', 'linux-x64', 'macos-arm64', 'macos-x64', 'windows-arm64', 'windows-x64', 'windows-x86']);
  assert.deepEqual(Object.keys(manifest.alternates).sort(), ['linux-arm64', 'linux-x64']);
  for (const [key, asset] of Object.entries(manifest.assets)) {
    if (asset.status === 'published') {
      assert.match(asset.url, /^https:\/\/github\.com\//);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/i);
      assert.ok(asset.name);
    } else {
      assert.equal(asset.status, 'not-published');
      assert.equal(asset.url, '');
      assert.equal(asset.sha256, '');
    }
  }
});

test('CI matrix builds all seven desktop architectures using the embedded runtime', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  for (const platform of ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64']) {
    assert.ok(workflow.includes('platform: ' + platform), 'missing ' + platform);
  }
  assert.match(workflow, /runner: windows-11-arm/);
  assert.match(workflow, /runner: ubuntu-24\.04-arm/);
  assert.match(workflow, /runner: macos-15-intel/);
  assert.match(workflow, /runner: macos-15/);
  assert.match(workflow, /npx tauri build --bundles/);
  assert.match(workflow, /npx tauri icon frontend\/public\/assets\/titan-icon-512\.png/);
  assert.match(workflow, /scripts\/package-platform-release\.mjs/);
  assert.doesNotMatch(workflow, /llama-server|build-llama-runtime/);
});

test('release sync requires matching ARM64 and x64 installer files and checksum sidecars', async () => {
  const script = await read('../scripts/sync-release-manifest.mjs');
  for (const key of ['windows-x86', 'windows-x64', 'windows-arm64', 'linux-x64', 'linux-arm64', 'macos-x64', 'macos-arm64']) assert.ok(script.includes(`'${key}'`));
  assert.match(script, /Missing SHA-256 sidecar/);
  assert.match(script, /Required release asset missing/);
  assert.doesNotMatch(script, /key === 'macos-arm64'[\s\S]{0,500}status: 'coming_soon'/);
});

test('site metadata is generated from the real repository and configured production URL', async () => {
  const script = await read('../site/prepare-site.mjs');
  assert.match(script, /GITHUB_REPOSITORY/);
  assert.match(script, /SITE_URL/);
  assert.match(script, /sitemap\.xml/);
  assert.match(script, /robots\.txt/);
  assert.match(script, /rel="canonical"/);
  const html = await read('../site/index.html');
  assert.match(html, /property="og:image"/);
  assert.match(html, /name="twitter:image"/);
  assert.match(html, /twitter:card" content="summary_large_image/);
  assert.match(html, /data-repository-link/);
  assert.match(html, /Changelog/i);
});

test('production website host is Cloudflare Pages, not disabled GitHub Pages', async () => {
  const workflow = await read('../.github/workflows/site.yml');
  const deploymentNotes = await read('../site/DEPLOY.txt');
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /GitHub Pages is not enabled/);
  assert.match(workflow, /https:\/\/titan-llm-studio\.pages\.dev/);
  assert.doesNotMatch(workflow, /actions\/deploy-pages/);
  assert.match(deploymentNotes, /Cloudflare Pages/);
  assert.match(deploymentNotes, /node site\/prepare-site\.mjs/);
});


test('sitemap lastmod is reproducible and does not change on every build', async () => {
  const { resolveLastModified } = await import('../site/prepare-site.mjs');
  const existing = '<url><lastmod>2026-12-20</lastmod></url>';
  assert.equal(resolveLastModified({}, existing), '2026-12-20');
  assert.equal(resolveLastModified({ SITE_LAST_MODIFIED: '2026-12-22' }, existing), '2026-12-22');
  assert.equal(
    resolveLastModified({ SOURCE_DATE_EPOCH: '1797897600' }, existing),
    new Date(1797897600 * 1000).toISOString().slice(0, 10)
  );
  assert.equal(resolveLastModified({ SITE_LAST_MODIFIED: 'not-a-date' }, existing), '2026-12-20');
});

test('site preparation creates canonical, sitemap, robots, social image and real repository links from deployment settings', async () => {
  const { prepareSite } = await import('../site/prepare-site.mjs');
  const siteDir = await mkdtemp(path.join(tmpdir(), 'titan-site-seo-'));
  try {
    await copyFile(new URL('../site/index.html', import.meta.url), path.join(siteDir, 'index.html'));
    await writeFile(path.join(siteDir, 'sitemap.xml'), '<urlset><url><lastmod>2026-12-20</lastmod></url></urlset>');
    const config = await prepareSite({
      GITHUB_REPOSITORY: 'sample-owner/titan-studio',
      SITE_URL: 'https://studio.example.test/downloads',
    }, siteDir);
    const html = await readFile(path.join(siteDir, 'index.html'), 'utf8');
    const sitemap = await readFile(path.join(siteDir, 'sitemap.xml'), 'utf8');
    const robots = await readFile(path.join(siteDir, 'robots.txt'), 'utf8');
    const generatedConfig = JSON.parse(await readFile(path.join(siteDir, 'site-config.json'), 'utf8'));
    assert.equal(config.repositoryUrl, 'https://github.com/sample-owner/titan-studio');
    assert.equal(config.releasesUrl, 'https://github.com/sample-owner/titan-studio/releases');
    assert.equal(config.changelogUrl, 'https://github.com/sample-owner/titan-studio/blob/main/CHANGELOG.md');
    assert.match(html, /rel="canonical" href="https:\/\/studio\.example\.test\/downloads\//);
    assert.match(html, /property="og:url" content="https:\/\/studio\.example\.test\/downloads\//);
    assert.match(html, /property="og:image" content="https:\/\/studio\.example\.test\/downloads\/social-preview\.png"/);
    assert.match(sitemap, /<loc>https:\/\/studio\.example\.test\/downloads\//);
    assert.match(sitemap, /<lastmod>2026-12-20<\/lastmod>/);
    assert.match(robots, /Sitemap: https:\/\/studio\.example\.test\/downloads\/sitemap\.xml/);
    assert.deepEqual(generatedConfig, config);
  } finally {
    await rm(siteDir, { recursive: true, force: true });
  }
});

test('GitHub Pages URL is derived safely when no custom domain is configured', async () => {
  const { resolveSiteUrl } = await import('../site/prepare-site.mjs');
  assert.equal(resolveSiteUrl({ GITHUB_REPOSITORY: 'sample-owner/titan-studio' }), 'https://sample-owner.github.io/titan-studio/');
  assert.equal(resolveSiteUrl({ GITHUB_REPOSITORY: 'sample-owner/sample-owner.github.io' }), 'https://sample-owner.github.io/');
  assert.equal(resolveSiteUrl({ SITE_URL: 'http://not-https.example' }), '');
});
