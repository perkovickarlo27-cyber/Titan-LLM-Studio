import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_KEY,
  getComputerUseReadiness,
  loadDesktopPreferences,
  normalizeDesktopPreferences,
  resolveTheme,
  saveDesktopPreferences
} from '../native-app/frontend/src/preferences.js';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    values
  };
}

test('desktop preferences start with safe defaults and Computer Use fully off', () => {
  const preferences = normalizeDesktopPreferences();
  assert.equal(preferences.appearance.theme, 'system');
  assert.equal(preferences.appearance.density, 'comfortable');
  assert.equal(preferences.agent.planBeforeActions, true);
  assert.equal(preferences.computerUse.allowWhenAvailable, false);
  assert.equal(preferences.computerUse.browserScope, false);
  assert.equal(preferences.computerUse.desktopScope, false);
});

test('desktop preferences persist valid appearance and agent customizations', () => {
  const storage = memoryStorage();
  const result = saveDesktopPreferences({
    appearance: { theme: 'dark', density: 'compact', scale: 110, sidebar: 'compact', chatWidth: 'full', motion: false },
    agent: { effort: 'high', mode: 'ultra-code', maxPasses: 32, responseDetail: 'detailed', planBeforeActions: true }
  }, storage);
  assert.equal(result.saved, true);
  assert.equal(storage.getItem(PREFERENCES_KEY) !== null, true);
  const loaded = loadDesktopPreferences(storage);
  assert.equal(loaded.appearance.theme, 'dark');
  assert.equal(loaded.appearance.scale, 110);
  assert.equal(loaded.appearance.motion, false);
  assert.equal(loaded.agent.effort, 'high');
  assert.equal(loaded.agent.mode, 'ultra-code');
  assert.equal(loaded.agent.maxPasses, 32);
  assert.equal(loaded.agent.responseDetail, 'detailed');
});

test('legacy UltraCode effort migrates into its separate agent mode', () => {
  const migrated = normalizeDesktopPreferences({ agent: { effort: 'ultra-code' } });
  assert.equal(migrated.agent.effort, 'medium');
  assert.equal(migrated.agent.mode, 'ultra-code');
});

test('invalid or malformed persisted settings are normalized instead of crashing startup', () => {
  const storage = memoryStorage({ [PREFERENCES_KEY]: '{broken json' });
  const loaded = loadDesktopPreferences(storage);
  assert.deepEqual(loaded, normalizeDesktopPreferences(DEFAULT_PREFERENCES));
  const unsafe = normalizeDesktopPreferences({
    appearance: { theme: 'neon', density: 'huge', scale: 999, sidebar: 'hidden' },
    agent: { maxPasses: 10000, responseDetail: 'unbounded' },
    computerUse: { allowWhenAvailable: 'yes', browserScope: true }
  });
  assert.equal(unsafe.appearance.theme, 'system');
  assert.equal(unsafe.appearance.scale, 100);
  assert.equal(unsafe.agent.maxPasses, 20);
  assert.equal(unsafe.computerUse.allowWhenAvailable, false);
});

test('settings storage failures fall back safely without breaking the app', () => {
  const broken = { getItem() { throw new Error('storage unavailable'); }, setItem() { throw new Error('quota'); } };
  assert.equal(loadDesktopPreferences(broken).appearance.theme, 'system');
  const result = saveDesktopPreferences({ appearance: { theme: 'dark' } }, broken);
  assert.equal(result.saved, false);
  assert.equal(result.preferences.appearance.theme, 'dark');
});

test('system appearance resolves from the operating system preference', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('invalid', false), 'light');
});

test('Computer Use never reports ready without real adapters and explicit scope consent', () => {
  const requested = normalizeDesktopPreferences({
    computerUse: { allowWhenAvailable: true, browserScope: true, desktopScope: true }
  });
  const unavailable = getComputerUseReadiness(requested, { browserAdapter: false, desktopAdapter: false });
  assert.equal(unavailable.enabled, false);
  assert.equal(unavailable.browserReady, false);
  assert.equal(unavailable.desktopReady, false);
  assert.match(unavailable.message, /not included in this build/i);
});

test('Computer Use requires both an adapter and the matching explicit permission scope', () => {
  const browserAllowed = normalizeDesktopPreferences({
    computerUse: { allowWhenAvailable: true, browserScope: true, desktopScope: false }
  });
  const status = getComputerUseReadiness(browserAllowed, { browserAdapter: true, desktopAdapter: true });
  assert.equal(status.browserReady, true);
  assert.equal(status.desktopReady, false);
  assert.equal(status.enabled, true);
});
