import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('Titan owns the GGUF metadata reader instead of spawning an inference server', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const engine = await read('../native-app/src-tauri/src/engine/mod.rs');
  const gguf = await read('../native-app/src-tauri/src/engine/gguf.rs');
  assert.match(rust, /mod engine;/);
  assert.match(rust, /engine::gguf::inspect_file/);
  assert.match(engine, /pub mod gguf/);
  assert.match(gguf, /GGUF/);
  assert.match(gguf, /general\.architecture/);
  assert.match(gguf, /tensor_count/);
  assert.match(gguf, /data_offset/);
  assert.doesNotMatch(rust, /llama-server|llama\.cpp|llama_server/i);
  assert.doesNotMatch(rust, /TcpListener|tokio::sync::watch|process_chat_sse_line/);
});

test('Titan reports model inspection separately from text-generation readiness', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /inference_ready:\s*false/);
  assert.match(rust, /native transformer inference and token-generation kernels are not implemented/i);
  assert.match(frontend, /inferenceReady/);
  assert.match(frontend, /Native token-generation kernels are in development/i);
});

test('Titan exposes the parsed GGUF report and bounded tensor preview to the UI', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  const css = await read('../native-app/frontend/src/design-system.css');
  assert.match(rust, /inspection: engine::GgufInspection/);
  assert.match(rust, /inspection: inspection_for_ui/);
  assert.match(frontend, /id="model-inspection"/);
  assert.match(frontend, /function renderModelInspection/);
  for (const field of ['architecture','tokenizer','contextLength','vocabularySize','embeddingLength','blockCount','tensorPreview','quantizationTypes']) {
    assert.ok(frontend.includes(field), 'missing GGUF detail: ' + field);
  }
  assert.match(frontend, /Unknown or mixed/);
  assert.match(frontend, /does not mean token generation is ready/);
  assert.match(css, /\.inspection-grid/);
  assert.match(css, /\.inspection-tensor/);
});

test('release and automated source-import workflows cannot build or publish from branch pushes', async () => {
  const release = await read('../.github/workflows/release.yml');
  const importer = await read('../.github/workflows/import-alpha05.yml');
  assert.match(release, /Titan release pipeline \(paused\)/);
  assert.match(release, /workflow_dispatch:/);
  assert.doesNotMatch(release, /^\s+push:/m);
  assert.doesNotMatch(release, /softprops\/action-gh-release|upload-artifact|create release/i);
  assert.doesNotMatch(release, /llama-server|llama\.cpp|VULKAN_SDK/i);
  assert.match(importer, /Titan source import \(paused\)/);
  assert.doesNotMatch(importer, /^\s+push:/m);
  assert.doesNotMatch(importer, /git push|contents:\s*write/i);
});

test('desktop navigation uses bundled PNG assets instead of hand-authored SVG path icons', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const styles = await read('../native-app/frontend/src/design-system.css');
  for (const name of ['home','chat','folder','models','tools','computer','memory','chart','settings']) {
    assert.ok(frontend.includes('/assets/icons/' + name + '.png'), 'missing PNG icon ' + name);
  }
  assert.doesNotMatch(frontend, /<svg\b|<path d=/);
  assert.match(styles, /\.icon-png|\.nav-icon/);
});
