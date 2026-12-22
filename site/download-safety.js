/**
 * Accept only Titan installer assets from the canonical GitHub release path.
 * HTTPS alone is not a trust boundary: arbitrary third-party hosts are rejected.
 */
const TITAN_RELEASE_PATH = /^\/perkovickarl27-cyber\/Titan-LLM-Studio\/releases\/download\/v\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?\/[A-Za-z0-9._+-]+$/;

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
      !TITAN_RELEASE_PATH.test(url.pathname)
    ) return '#';
    return url.href;
  } catch {
    return '#';
  }
}
