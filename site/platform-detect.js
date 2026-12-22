/**
 * Detect the operating-system target and machine architecture using browser hints.
 * Never infer x64 just because the browser cannot expose its CPU architecture.
 */
export const platformLabels = {
  'windows-x64': ['Windows x64', '64-bit Intel / AMD · EXE installer', 'WIN'],
  'windows-arm64': ['Windows ARM64', '64-bit ARM · EXE installer', 'WIN'],
  'windows-x86': ['Windows x86', '32-bit Intel / AMD · EXE installer', 'WIN'],
  'windows-unknown': ['Windows · CPU unknown', 'This browser did not reveal the CPU architecture. Choose manually or check Windows System type.', 'WIN'],
  'linux-x64': ['Linux x64', '64-bit Intel / AMD · AppImage / DEB', 'LINUX'],
  'linux-arm64': ['Linux ARM64', '64-bit ARM · AppImage / DEB', 'LINUX'],
  'linux-armhf': ['Linux ARM 32-bit', '32-bit ARM · no installer published', 'LINUX'],
  'linux-x86': ['Linux x86', '32-bit Intel / AMD · no installer published', 'LINUX'],
  'linux-unknown': ['Linux · CPU unknown', 'This browser did not reveal the CPU architecture. Choose manually or check your distribution details.', 'LINUX'],
  'macos-x64': ['macOS Intel', 'Intel 64-bit · DMG installer', 'MAC'],
  'macos-arm64': ['macOS Apple Silicon', 'ARM64 · DMG installer', 'MAC'],
  'macos-unknown': ['macOS · CPU unknown', 'Choose Intel or Apple Silicon manually. No architecture is guessed.', 'MAC'],
  'android-arm64': ['Android ARM64', '64-bit ARM mobile · no APK published', 'MOBILE'],
  'android-armhf': ['Android ARM 32-bit', '32-bit ARM mobile · no APK published', 'MOBILE'],
  'android-x64': ['Android x64', '64-bit Intel / AMD mobile · no APK published', 'MOBILE'],
  'android-x86': ['Android x86', '32-bit Intel / AMD mobile · no APK published', 'MOBILE'],
  'android-unknown': ['Android · CPU unknown', 'This browser did not reveal the CPU architecture. No APK is published.', 'MOBILE'],
  'ios-unknown': ['iOS / iPadOS', 'Apple mobile builds are not included in this preview.', 'MOBILE'],
};

function normalizeOs(platform, userAgent) {
  const p = String(platform || '').toLowerCase();
  const ua = String(userAgent || '').toLowerCase();
  if (/android/.test(p) || /android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua) || /ios|ipados/.test(p)) return 'ios';
  if (/win|windows/.test(p) || /windows nt|win64/.test(ua)) return 'windows';
  if (/mac|darwin/.test(p) || /macintosh|mac os/.test(ua)) return 'macos';
  if (/linux|x11/.test(p) || /linux/.test(ua)) return 'linux';
  return null;
}

function normalizeArchitecture(hints, userAgent) {
  const arch = String(hints.architecture || '').toLowerCase();
  const bitness = String(hints.bitness || '').toLowerCase();
  const ua = String(userAgent || '').toLowerCase();

  if (/aarch64|arm64/.test(arch) || /aarch64|arm64|armv8/.test(ua)) return 'arm64';
  if (/arm/.test(arch) && bitness === '64') return 'arm64';
  if (/armv7|armv6|armhf|arm32|armeabi-v7a/.test(arch) || /armv7|armv6|armhf|arm32|armeabi-v7a/.test(ua)) return 'armhf';
  if (/arm/.test(arch) && bitness === '32') return 'armhf';

  if (/x86_64|amd64|x64/.test(arch) || /x86_64|amd64|win64|wow64|x64/.test(ua)) return 'x64';
  if (/x86/.test(arch) && bitness === '64') return 'x64';
  if (/i[3-6]86|i86pc|x86/.test(arch) || /i[3-6]86|i86pc/.test(ua) || (/x86/.test(arch) && bitness === '32') || (/win32/.test(ua) && /(?:^|[; )])x86(?:[; )]|$)/.test(ua))) return 'x86';

  return null;
}

export function platformFromHints(hints = {}, userAgent = '') {
  const os = normalizeOs(hints.platform, userAgent);
  if (!os) return null;
  if (os === 'ios') return 'ios-unknown';

  const architecture = normalizeArchitecture(hints, userAgent);
  if (!architecture) return `${os}-unknown`;

  if (os === 'android') {
    if (architecture === 'arm64' || architecture === 'armhf' || architecture === 'x64' || architecture === 'x86') return `android-${architecture}`;
    return 'android-unknown';
  }
  if (os === 'macos') return architecture === 'armhf' ? 'macos-unknown' : `macos-${architecture}`;
  if (os === 'windows') return architecture === 'armhf' ? 'windows-unknown' : `windows-${architecture}`;
  if (os === 'linux') return `linux-${architecture}`;
  return null;
}
