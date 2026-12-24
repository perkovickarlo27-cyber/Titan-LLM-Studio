import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const frontend = await readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../native-app/frontend/src/design-system.css', import.meta.url), 'utf8');
const brandStyles = await readFile(new URL('../native-app/frontend/src/brand-refresh.css', import.meta.url), 'utf8');

test('desktop navigation exposes the core Titan workspaces with real SVG icons', () => {
  for (const view of ['home','chat','project','models','tools','computer','memory','benchmarks','settings']) {
    assert.match(frontend, new RegExp('data-view="' + view + '"'));
  }
  assert.match(frontend, /function icon\(name\)/);
  assert.match(frontend, /<svg viewBox="0 0 24 24"/);
  assert.doesNotMatch(frontend, /nav-glyph/);
});

test('Computer Use exposes a real consent-gated browser adapter while Desktop and vision stay unavailable', () => {
  assert.match(frontend, /id="view-computer"/);
  assert.match(frontend, /id="computer-status-title"/);
  assert.match(frontend, /Start isolated browser[\s\S]*?disabled/);
  assert.match(frontend, /Desktop adapter unavailable[\s\S]*?disabled/);
  assert.match(frontend, /computerUseCapabilities: { browserAdapter: false, desktopAdapter: false, visionAvailable: false }/);
  assert.match(frontend, /getComputerUseReadiness\(state\.preferences,state\.computerUseCapabilities\)/);
});

test('settings expose persistent layout, appearance, agent and Computer Use controls', () => {
  for (const preference of [
    'appearance.theme','appearance.density','appearance.scale','appearance.sidebar','appearance.chatWidth','appearance.motion',
    'startup.showIntro','startup.restoreLastModel','agent.effort','agent.maxPasses','agent.responseDetail','agent.planBeforeActions',
    'computerUse.allowWhenAvailable','computerUse.browserScope','computerUse.desktopScope','computerUse.showPreview','computerUse.retainSessionHistory','computerUse.allowedDomains'
  ]) assert.ok(frontend.includes('data-pref="' + preference + '"'), 'missing ' + preference);
  assert.match(frontend, /function showSettingsTab/);
  assert.match(frontend, /function applyDesktopPreferences/);
  assert.match(frontend, /function persistDesktopPreferences/);
});

test('agent preferences affect the real local tool loop and do not remove write approval', () => {
  assert.match(frontend, /function getAgentPreferencePrompt/);
  assert.match(frontend, /content:systemPrompt\(\)\+preferencePrompt\+effortPrompt/);
  assert.match(frontend, /const maxPasses=Math\.min\(effortProfile\.passes,state\.preferences\.agent\.maxPasses\)/);
  assert.match(frontend, /for\(let step=0;step<maxPasses;step\+\+\)/);
  assert.match(frontend, /Every project write, rename, delete or folder creation still requires the native approval flow/);
});

test('refreshed workstation layout supports density, scale, sidebar modes and small displays', () => {
  assert.match(styles, /body\[data-density="compact"\]/);
  assert.match(styles, /body\[data-density="spacious"\]/);
  assert.match(styles, /body\[data-sidebar="compact"\]/);
  assert.match(styles, /--ui-scale/);
  assert.match(styles, /@media\(max-width:640px\)/);
  assert.match(styles, /prefers-reduced-motion:reduce/);
});

test('quick-open palette and tool search are interactive and keyboard accessible', () => {
  assert.match(frontend, /function installCommandPalette\(\)/);
  assert.match(frontend, /event\.ctrlKey\|\|event\.metaKey/);
  assert.match(frontend, /command-palette-search/);
  assert.match(frontend, /function bindAgentToolSearch\(\)/);
  assert.match(frontend, /tool-search-empty/);
  assert.match(brandStyles, /\.command-palette::backdrop/);
  assert.match(brandStyles, /@keyframes titan-view-enter/);
  assert.match(brandStyles, /prefers-reduced-motion:reduce/);
  assert.match(brandStyles, /body\[data-motion="off"\]/);
});

test('desktop theme uses grayscale tokens and existing PNG brand assets', () => {
  assert.match(frontend, /import '\.\/brand-refresh\.css'/);
  assert.match(brandStyles, /--blue:#171717/);
  assert.match(brandStyles, /--blue-soft:#f0f0ee/);
  assert.match(frontend, /titan-icon-192\.png/);
  assert.match(frontend, /titan-icon-512\.png/);
});
