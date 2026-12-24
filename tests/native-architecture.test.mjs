import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async p => readFile(new URL(p, import.meta.url), 'utf8');
const rust = await read('../native-app/src-tauri/src/lib.rs');
const frontend = await read('../native-app/frontend/src/main.js');
const cargo = await read('../native-app/src-tauri/Cargo.toml');
const capability = await read('../native-app/src-tauri/capabilities/default.json');
const embedded = await read('../native-app/frontend/src/embedded-runtime.js');

test('Tauri app has a mobile library entry point and is not main.rs-only', async () => {
  assert.match(rust, /#\[cfg_attr\(mobile, tauri::mobile_entry_point\)\]/);
  assert.match(rust, /pub fn run\(\)/);
  assert.match(cargo, /crate-type = \["staticlib", "cdylib", "rlib"\]/);
});

test('inference is embedded in the Tauri process, with no llama-server executable or localhost HTTP bridge', () => {
  assert.match(cargo, /tauri-plugin-llama-crab\s*=\s*["=0-9.]+/);
  assert.match(rust, /\.plugin\(tauri_plugin_llama_crab::init\(\)\)/);
  assert.match(capability, /llama-crab:default/);
  assert.match(frontend, /createEmbeddedRuntime/);
  assert.match(frontend, /embeddedRuntime\.load\(/);
  assert.match(frontend, /embeddedRuntime\.unload\(/);
  assert.match(frontend, /embeddedRuntime\.chat\(/);
  for (const command of ['plugin:llama-crab|load_model','plugin:llama-crab|unload_model','plugin:llama-crab|stream_chat_completion','plugin:llama-crab|cancel']) {
    assert.ok(embedded.includes(command), 'missing embedded runtime command: ' + command);
  }
  assert.doesNotMatch(rust, /llama-server|TcpListener::bind|process_chat_sse_line/);
  assert.ok(rust.includes('fn resolve_model_path('));
  assert.ok(rust.includes('path.starts_with(&root)'));
  assert.ok(cargo.includes('features = ["vulkan"]'));
  assert.ok(rust.includes('Embedded llama.cpp Vulkan backend is compiled'));
  assert.doesNotMatch(rust, /async fn native_chat|async fn start_runtime|fn stop_runtime|fn cancel_native_chat/);
  assert.doesNotMatch(frontend, /invoke\(['"](?:start_runtime|stop_runtime|native_chat|cancel_native_chat)['"]/);
});

test('model cancellation is wired to an AbortController for the in-process streaming request', () => {
  assert.match(frontend, /new AbortController\(/);
  assert.match(frontend, /\.abort\(\)/);
  assert.match(embedded, /new Channel\(/);
  assert.match(embedded, /signal\?\.addEventListener\('abort'/);
  assert.match(embedded, /requestId/);
});

test('project tool commands validate relative paths and keep a project-root boundary', () => {
  assert.match(rust, /fn safe_relative\(/);
  assert.match(rust, /Parent and root path segments are not allowed/);
  assert.match(rust, /Destination escapes the selected project/);
  assert.match(rust, /fn backup_file\(/);
});

test('GGUF import is chunked instead of copying a multi-gigabyte model through one IPC payload', () => {
  assert.match(rust, /fn begin_model_import\(/);
  assert.match(rust, /fn append_model_import_chunk\(/);
  assert.match(rust, /data\.len\(\) > 2 \* 1024 \* 1024/);
  assert.match(frontend, /1024\*1024/);
  assert.match(frontend, /append_model_import_chunk/);
});

test('AI agent exposes project, staged approval and memory tools without generic shell execution', () => {
  assert.match(frontend, /project_list_tree/);
  assert.match(frontend, /project_read_file/);
  assert.match(frontend, /project_stage_write_file/);
  assert.match(frontend, /project_apply_staged_write/);
  assert.match(frontend, /project_discard_staged_write/);
  assert.match(rust, /project_stage_write_file, project_discard_staged_write, project_apply_staged_write/);
  assert.match(frontend, /memory_save/);
  assert.doesNotMatch(frontend, /shell_exec|run_command|execute_terminal/);
});

test('incomplete GGUF imports close and remove their temporary fragment', () => {
  assert.match(rust, /if transfer\.written_bytes != transfer\.expected_bytes[\s\S]{0,400}drop\(transfer\.file\)[\s\S]{0,160}remove_file\(&temporary_path\)/);
  assert.match(rust, /Remove interrupted model-import fragments from a previous app session/);
  assert.match(rust, /name\.starts_with\("\.import-"\) \|\| name\.starts_with\("\.local-"\)/);
  assert.match(rust, /name\.ends_with\("\.part"\)/);
});

test('approved project file writes have a Windows-safe replacement and rollback path', () => {
  const apply = rust.slice(rust.indexOf('fn project_apply_staged_write'), rust.indexOf('fn project_rename_file'));
  assert.match(apply, /fs::rename\(&target, &displaced\)/);
  assert.match(apply, /fs::rename\(&displaced, &target\)/);
  assert.match(apply, /the original was restored/);
  assert.match(apply, /backup_file\(&root, &target, "approved-edit"\)/);
});

test('automatic warm start skips a model above the estimated safe RAM budget', () => {
  assert.match(frontend, /if\(automatic\)\{\$\('runtime-status'\)\.textContent='Warm start skipped:/);
  assert.match(frontend, /if\(available&&estimate\.totalBytes&&estimate\.totalBytes>available\*0\.9\)/);
  assert.match(frontend, /if\(!confirm\(warning\)\)return/);
});

test('Titan uses the real supplied PNG brand mark in its website and native identity assets', async () => {
  const files = [
    '../site/titan-mark.png', '../site/social-preview.png',
    '../native-app/frontend/public/assets/titan-icon-192.png',
    '../native-app/frontend/public/assets/titan-icon-512.png',
  ];
  for (const file of files) {
    const stat = await import('node:fs/promises').then(fs => fs.stat(new URL(file, import.meta.url)));
    assert.ok(stat.size > 1000, `${file} should be a real image asset`);
  }
});
