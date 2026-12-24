import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const rust = await read('../native-app/src-tauri/src/lib.rs');
const cargo = await read('../native-app/src-tauri/Cargo.toml');
const engine = await read('../native-app/src-tauri/src/titan_engine.rs');
const frontend = await read('../native-app/frontend/src/main.js');
const motion = await read('../native-app/frontend/src/design-system.css');
const workflow = await read('../.github/workflows/release.yml');

test('native runtime is a first-party Titan Server Engine and has no llama.cpp or Vulkan runtime path', () => {
  assert.match(rust, /mod titan_engine;/);
  assert.match(rust, /Titan Server Engine/);
  assert.doesNotMatch(rust, /llama-server|llama\.cpp|vulkan/i);
  assert.doesNotMatch(cargo, /llama|vulkan/i);
  assert.doesNotMatch(workflow, /build-llama-runtime|llama-server|Vulkan/i);
  assert.match(engine, /127\.0\.0\.1/);
  assert.match(engine, /health/);
  assert.match(engine, /api.?token|authorization/i);
});

test('Computer Use is a real ON/OFF toggle beside the chat composer, not a navigation shortcut', () => {
  assert.match(frontend, /id="computer-use-quick"[\s\S]*?aria-pressed="false"/);
  assert.match(frontend, /Computer Use OFF/);
  assert.match(frontend, /function toggleQuickComputerUse\(/);
  assert.match(frontend, /computer-use-quick['"]\)\?\.addEventListener\('click',toggleQuickComputerUse\)/);
  assert.match(frontend, /renderQuickComputerUseToggle\(/);
  assert.doesNotMatch(frontend, /data-open-computer/);
});

test('desktop entry transitions are deliberate, layered and respect reduced-motion preferences', () => {
  assert.match(motion, /@keyframes titan-view-enter/);
  assert.match(motion, /@keyframes titan-message-enter/);
  assert.match(motion, /@keyframes titan-intro-exit/);
  assert.match(motion, /prefers-reduced-motion:\s*reduce/);
  assert.match(motion, /\.view\.active/);
});
