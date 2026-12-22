/**
 * Allow only Titan installer assets from this repository's canonical GitHub release path.
 * HTTPS alone is not a trust boundary: arbitrary third-party hosts are rejected.
 */
const TITAN_RELEASE_PREFIX = '/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/';

function isTitanReleaseAssetPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(TITAN_RELEASE_PREFIX)) return false;
  const parts = pathname.slice(TITAN_RELEASE_PREFIX.length).split('/');
  if (parts.length !== 2) return false;
  const [tag, filename] = parts;
  return /^v\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(tag)
    && /^[A-Za-z0-9._+-]+$/.test(filename);
}

export function safeExternalDownloadUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '#';
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.hostname.toLowerCase() !== 'github.com' ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !isTitanReleaseAssetPath(url.pathname)
    ) return '#';
    return url.href;
  } catch {
    return '#';
  }
}
