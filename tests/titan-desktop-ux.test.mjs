import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const frontend = await read('../native-app/frontend/src/main.js');
const styles = await read('../native-app/frontend/src/design-system.css');

test('Computer Use is an accessible ON/OFF control directly beside the chat composer', () => {
  assert.match(frontend, /id="computer-use-quick"[\s\S]*?aria-pressed="false"[\s\S]*?Computer Use OFF/);
  assert.match(frontend, /function toggleQuickComputerUse\(/);
  assert.match(frontend, /function renderQuickComputerUseToggle\(/);
  assert.match(frontend, /computer-use-quick['"]\)\?\.addEventListener\('click',toggleQuickComputerUse\)/);
  assert.doesNotMatch(frontend, /data-open-computer/);
});

test('Computer Use OFF stops the active isolated browser before revoking its permissions', () => {
  const toggle = frontend.slice(frontend.indexOf('async function toggleQuickComputerUse'), frontend.indexOf('function renderComputerUseSession'));
  assert.ok(toggle.indexOf('await stopComputerBrowser()') < toggle.indexOf("setDesktopPreference('computerUse.allowWhenAvailable',false)"));
  assert.match(toggle, /setDesktopPreference\('computerUse\.browserScope',false\)/);
  assert.match(toggle, /setDesktopPreference\('computerUse\.allowWhenAvailable',true\)/);
  assert.match(toggle, /No supported Chromium or Edge browser is available/);
});

test('desktop screen, message, dashboard and intro motion has reduced-motion fallbacks', () => {
  for (const name of ['titan-view-enter','titan-message-enter','titan-composer-enter','titan-intro-exit']) {
    assert.match(styles, new RegExp('@keyframes\\s+' + name));
  }
  assert.match(styles, /\.view\.active\s*\{/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /body\[data-motion="off"\]/);
  assert.match(frontend, /window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\|\|!state\.preferences\.appearance\.motion/);
});
