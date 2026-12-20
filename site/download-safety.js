/** Accept only absolute HTTPS release URLs from the published manifest. */
export function safeExternalDownloadUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '#';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '#';
  } catch {
    return '#';
  }
}
