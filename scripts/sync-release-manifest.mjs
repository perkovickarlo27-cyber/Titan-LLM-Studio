import { readFile, writeFile } from 'node:fs/promises';

const repository = process.env.GITHUB_REPOSITORY;
const tag = process.env.RELEASE_TAG;
const token = process.env.GITHUB_TOKEN;
if (!repository || !tag || !token) throw new Error('GITHUB_REPOSITORY, RELEASE_TAG and GITHUB_TOKEN are required.');

const packageJson = JSON.parse(await readFile(new URL('../native-app/package.json', import.meta.url), 'utf8'));
const expectedTag = `v${packageJson.version}`;
const allowRenamedBuild = process.env.ALLOW_RENAMED_BUILD === 'true';
if (tag !== expectedTag && !allowRenamedBuild) throw new Error(`Release tag/version mismatch: expected ${expectedTag}, received ${tag}`);
if (allowRenamedBuild && !/^v11\\.0\\.0$/.test(tag)) throw new Error(`Renamed build publishing is restricted to v11.0.0, received ${tag}`);

const api = `https://api.github.com/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`;
const releaseResponse = await fetch(api, {
  headers: {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
  },
});
if (!releaseResponse.ok) throw new Error(`GitHub release lookup failed: HTTP ${releaseResponse.status}`);
const release = await releaseResponse.json();
if (release.tag_name !== tag) throw new Error(`Release response tag/version mismatch: expected ${tag}, received ${release.tag_name}`);
const releaseAssets = release.assets || [];

const primaryMatchers = {
  'windows-x86': { test: name => /_x86-setup\.exe$/i.test(name), format: 'Windows x86 · 32-bit EXE installer' },
  'windows-x64': { test: name => /_x64-setup\.exe$/i.test(name), format: 'Windows x64 · EXE installer' },
  'windows-arm64': { test: name => /_arm64-setup\.exe$/i.test(name), format: 'Windows ARM64 · EXE installer' },
  'linux-x64': { test: name => /_(?:amd64|x86_64)\.AppImage$/i.test(name), format: 'Linux x64 · AppImage' },
  'linux-arm64': { test: name => /_(?:aarch64|arm64)\.AppImage$/i.test(name), format: 'Linux ARM64 · AppImage' },
  'macos-x64': { test: name => /_x64\.dmg$/i.test(name), format: 'macOS Intel · DMG installer' },
  'macos-arm64': { test: name => /_(?:aarch64|arm64)\.dmg$/i.test(name), format: 'macOS Apple Silicon · DMG installer' },
};
const alternateMatchers = {
  'linux-x64': { test: name => /_(?:amd64|x86_64)\.deb$/i.test(name), format: 'Debian / Ubuntu x64 · DEB package' },
  'linux-arm64': { test: name => /_(?:arm64|aarch64)\.deb$/i.test(name), format: 'Debian / Ubuntu ARM64 · DEB package' },
};

const manifest = JSON.parse(await readFile(new URL('../site/release-manifest.json', import.meta.url), 'utf8'));
manifest.version = String(release.tag_name || tag).replace(/^v/, '');
manifest.releaseApi = api;
manifest.channel = /alpha|beta|rc/i.test(manifest.version) ? 'preview' : 'stable';

async function mapAsset(asset, format) {
  if (!asset?.browser_download_url || !/^https:\/\//i.test(asset.browser_download_url)) {
    throw new Error(`Installer URL is missing or not HTTPS for ${asset?.name || 'unknown asset'}`);
  }
  const checksum = releaseAssets.find(item => item.name === `${asset.name}.sha256`);
  if (!checksum?.browser_download_url) throw new Error(`Missing SHA-256 sidecar for ${asset.name}`);
  const response = await fetch(checksum.browser_download_url);
  if (!response.ok) throw new Error(`Could not download checksum for ${asset.name}: HTTP ${response.status}`);
  const sha256 = (await response.text()).trim().split(/\s+/)[0].toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`Invalid SHA-256 sidecar for ${asset.name}`);
  const releaseDigest = /^sha256:([a-f0-9]{64})$/i.exec(String(asset.digest || ''))?.[1]?.toLowerCase();
  if (releaseDigest && releaseDigest !== sha256) {
    throw new Error(`SHA-256 sidecar does not match GitHub release asset digest for ${asset.name}`);
  }
  return {
    name: asset.name,
    url: asset.browser_download_url,
    size: `${(asset.size / (1024 * 1024)).toFixed(1)} MB`,
    sha256,
    status: 'published',
    format,
  };
}

for (const [key, matcher] of Object.entries(primaryMatchers)) {
  const asset = releaseAssets.find(item => matcher.test(item.name));
  if (!asset) throw new Error(`Required release asset missing for ${key}`);
  manifest.assets[key] = await mapAsset(asset, matcher.format);
}

manifest.alternates = manifest.alternates || {};
for (const [key, matcher] of Object.entries(alternateMatchers)) {
  const asset = releaseAssets.find(item => matcher.test(item.name));
  if (!asset) throw new Error(`Required DEB package missing for ${key}`);
  manifest.alternates[key] = [await mapAsset(asset, matcher.format)];
}

await writeFile(new URL('../site/release-manifest.json', import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Updated checksum-verified desktop downloads for ${manifest.version}: Windows x86, x64 and ARM64; Linux x64 and ARM64; macOS Intel and Apple Silicon.`);
