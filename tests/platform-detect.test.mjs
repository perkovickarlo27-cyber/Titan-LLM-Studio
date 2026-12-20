import test from 'node:test';
import assert from 'node:assert/strict';
import { platformFromHints, platformLabels } from '../site/platform-detect.js';

test('recognizes Android architecture without advertising an unpublished APK', () => {
  assert.equal(platformFromHints({ platform: 'Android', architecture: 'arm', bitness: '64' }, 'Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android-arm64');
  assert.equal(platformFromHints({ platform: 'Android', architecture: 'arm', bitness: '32' }, 'Mozilla/5.0 (Linux; Android 10; armv7l)'), 'android-armhf');
  assert.equal(platformFromHints({ platform: 'Android', architecture: 'x86', bitness: '64' }), 'android-x64');
});
test('detects Windows x64, ARM64 and 32-bit x86 separately', () => {
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'x86', bitness: '64' }, 'Windows NT 10.0; Win64; x64'), 'windows-x64');
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'arm', bitness: '64' }, 'Windows NT 10.0; ARM64'), 'windows-arm64');
  assert.equal(platformFromHints({ platform: 'Windows', architecture: 'x86', bitness: '32' }), 'windows-x86');
  assert.equal(platformFromHints({ platform: 'Windows' }, 'Windows NT 10.0'), 'windows-unknown');
});
test('detects Linux x64, ARM64, ARMHF and x86 separately', () => {
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'x86_64' }, 'X11; Linux x86_64'), 'linux-x64');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'arm' }, 'X11; Linux aarch64'), 'linux-arm64');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'arm', bitness: '32' }, 'X11; Linux armv7l'), 'linux-armhf');
  assert.equal(platformFromHints({ platform: 'Linux', architecture: 'x86', bitness: '32' }, 'X11; Linux i686'), 'linux-x86');
});
test('detects Intel and Apple Silicon macOS as distinct desktop download targets', () => {
  assert.equal(platformFromHints({ platform: 'macOS', architecture: 'arm', bitness: '64' }, 'Macintosh; Mac OS X'), 'macos-arm64');
  assert.equal(platformFromHints({ platform: 'macOS', architecture: 'x86', bitness: '64' }), 'macos-x64');
  assert.equal(platformFromHints({}, ''), null);
  assert.match(platformLabels['macos-x64'][1], /DMG installer/);
  assert.match(platformLabels['macos-arm64'][1], /DMG installer/);
});
test('labels known architecture targets while release availability remains manifest-controlled', () => {
  for (const key of ['windows-x64', 'windows-arm64', 'windows-x86', 'linux-x64', 'linux-arm64', 'linux-armhf', 'linux-x86']) {
    assert.ok(platformLabels[key], `${key} should have a human-readable target label`);
  }
  assert.ok(platformLabels['android-arm64']);
});
