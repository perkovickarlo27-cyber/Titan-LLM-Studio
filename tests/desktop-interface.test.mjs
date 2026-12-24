import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const frontend = await readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../native-app/frontend/src/design-system.css', import.meta.url), 'utf8');

test('desktop navigation exposes the core Titan workspaces with bundled PNG icons', () => {
  for (const view of ['home','chat','project','models','tools','computer','memory','benchmarks','settings']) {
    assert.match(frontend, new RegExp('data-view="' + view + '"'));
  }
  assert.match(frontend, /function icon\(name, className/);
  assert.match(frontend, /\/assets\/icons\/home\.png/);
  assert.match(frontend, /\/assets\/icons\/models\.png/);
  assert.doesNotMatch(frontend, /<svg\\b|<path d=/);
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

test('settings expose persistent layout and agent preferences while Computer Use controls live in its workspace', () => {
  for (const preference of [
    'appearance.theme','appearance.density','appearance.scale','appearance.sidebar','appearance.chatWidth','appearance.motion',
    'startup.showIntro','startup.restoreLastModel','agent.effort','agent.maxPasses','agent.responseDetail','agent.planBeforeActions',
    'computerUse.allowWhenAvailable','computerUse.browserScope','computerUse.desktopScope','computerUse.showPreview','computerUse.retainSessionHistory','computerUse.allowedDomains'
  ]) assert.ok(frontend.includes('data-pref="' + preference + '"'), 'missing ' + preference);
  assert.match(frontend, /id="agent-mode"[\s\S]*?ULTRACODE/);
  assert.match(frontend, /id="computer-use-quick"[\s\S]*?aria-pressed="false"[\s\S]*?Computer Use OFF/);
  assert.match(frontend, /function toggleQuickComputerUse\(/);
  assert.match(frontend, /function renderQuickComputerUseToggle\(/);
  assert.doesNotMatch(frontend, /data-open-computer/);
  assert.doesNotMatch(frontend, /data-settings-tab="computer"/);
  assert.match(frontend, /id="view-computer"[\s\S]*?data-pref="computerUse\.allowWhenAvailable"/);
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

test('UltraCode is a mode, not an effort option', () => {
  const effort = frontend.match(/<select id="agent-effort"[\s\S]*?<\/select>/)?.[0] || '';
  assert.ok(effort.includes('value="ultra"'));
  assert.ok(!effort.includes('value="ultra-code"'));
  assert.match(frontend, /codingMode=state\.mode==='ultra-code'/);
  assert.match(frontend, /effortProfiles\s*=\s*\{/);
});

test('refreshed workstation layout supports density, scale, sidebar modes and small displays', () => {
  assert.match(styles, /body\[data-density="compact"\]/);
  assert.match(styles, /body\[data-density="spacious"\]/);
  assert.match(styles, /body\[data-sidebar="compact"\]/);
  assert.match(styles, /--ui-scale/);
  assert.match(styles, /@media\(max-width:640px\)/);
  assert.match(styles, /prefers-reduced-motion:reduce/);
  assert.match(styles, /--ink:\s*#111111/i);
  assert.match(styles, /--blue:\s*#111111/i);
});
