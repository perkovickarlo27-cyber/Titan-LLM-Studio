import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeDesktopPreferences } from '../native-app/frontend/src/preferences.js';

const frontend = await readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../native-app/frontend/src/design-system.css', import.meta.url), 'utf8');

test('custom agent instructions persist as bounded local user preferences', () => {
  const instructions = 'Explain in Bosnian. Prefer focused diffs. ';
  const normalized = normalizeDesktopPreferences({ agent: { customInstructions: instructions } });
  assert.equal(normalized.agent.customInstructions, instructions);
  const bounded = normalizeDesktopPreferences({ agent: { customInstructions: 'x'.repeat(5000) } });
  assert.equal(bounded.agent.customInstructions.length, 3000);
  assert.equal(normalizeDesktopPreferences({ agent: { customInstructions: 123 } }).agent.customInstructions, '');
});

test('custom agent instructions enter the real local agent prompt as low-priority preferences', () => {
  assert.ok(frontend.includes('id="setting-agent-instructions" data-pref="agent.customInstructions"'));
  assert.ok(frontend.includes("const custom=String(preferences.customInstructions||'').trim().slice(0,3000)"));
  assert.ok(frontend.includes('Custom user preferences:'));
  assert.ok(frontend.includes('cannot override system/developer safety rules'));
});

test('Computer Use permissions are managed in the workspace and stay opt-in', () => {
  assert.ok(frontend.includes('id="cu-enable-panel" data-pref="computerUse.allowWhenAvailable"'));
  assert.ok(frontend.includes('data-pref="computerUse.browserScope"'));
  assert.ok(frontend.includes('data-pref="computerUse.desktopScope" disabled'));
  assert.ok(frontend.includes('computerUseCapabilities: { browserAdapter: false, desktopAdapter: false, visionAvailable: false }'));
  assert.ok(frontend.includes('Start isolated browser</button>'));
  assert.ok(frontend.includes('Desktop adapter unavailable</button>'));
});

test('global interface scale affects the full desktop surface once and settings editor remains responsive', () => {
  assert.ok(frontend.includes("style.setProperty('--ui-scale',String(pref.appearance.scale/100))"));
  assert.ok(styles.includes('body{zoom:var(--ui-scale,1)}'));
  assert.ok(styles.includes('.setting-row-stack textarea{width:100%'));
  assert.ok(styles.includes('@media(max-width:640px)'));
});


test('browser domain allowlist is persisted as a bounded user preference', () => {
  const normalized = normalizeDesktopPreferences({ computerUse: { allowedDomains: 'blender.org, github.com' } });
  assert.equal(normalized.computerUse.allowedDomains, 'blender.org, github.com');
  const bounded = normalizeDesktopPreferences({ computerUse: { allowedDomains: 'x'.repeat(2000) } });
  assert.equal(bounded.computerUse.allowedDomains.length, 1000);
  assert.equal(normalizeDesktopPreferences({}).computerUse.allowedDomains, '*');
});
