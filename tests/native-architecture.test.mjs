import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async path => readFile(new URL(path, import.meta.url), 'utf8');
const rust = await read('../native-app/src-tauri/src/lib.rs');
const frontend = await read('../native-app/frontend/src/main.js');
const cargo = await read('../native-app/src-tauri/Cargo.toml');
const gguf = await read('../native-app/src-tauri/src/engine/gguf.rs');

test('Tauri app has a mobile library entry point and is not main.rs-only', async () => {
  assert.match(rust, /#\[cfg_attr\(mobile, tauri::mobile_entry_point\)\]/);
  assert.match(rust, /pub fn run\(\)/);
  assert.match(cargo, /crate-type = \["staticlib", "cdylib", "rlib"\]/);
});

test('Titan owns an in-process GGUF reader and does not spawn an external inference server', () => {
  assert.match(rust, /mod engine;/);
  assert.match(rust, /engine::gguf::inspect_file/);
  assert.match(rust, /struct LoadedModelState/);
  assert.doesNotMatch(rust, /llama-server|llama\.cpp|TcpListener|Child\s*\{|process_chat_sse_line/i);
  assert.doesNotMatch(frontend, /llama-server|llama\.cpp/i);
  assert.doesNotMatch(cargo, /futures-util|tokio\s*=/i);
});

test('GGUF reader validates headers, metadata limits, tensor dimensions and aligned data ranges', () => {
  assert.match(gguf, /GGUF_MAGIC/);
  assert.match(gguf, /MAX_METADATA_BYTES/);
  assert.match(gguf, /general\.architecture/);
  assert.match(gguf, /alignment/);
  assert.match(gguf, /tensor_layout/);
  assert.match(gguf, /overlap/);
  assert.match(gguf, /Q4_K/);
  assert.match(gguf, /pub fn inspect_file/);
});

test('model inspection does not misrepresent an unfinished inference core as generation-ready', () => {
  assert.match(rust, /inference_ready:\s*false/);
  assert.match(rust, /native transformer inference and token-generation kernels are not implemented yet/i);
  assert.match(frontend, /inferenceReady/);
  assert.match(frontend, /Native token-generation kernels are in development/i);
  assert.match(frontend, /!state\.inferenceReady/);
});

test('Titan does not depend on an external Ollama server or its model cache', () => {
  assert.doesNotMatch(rust, /ollama|11434/i);
  assert.doesNotMatch(frontend, /ollama|11434/i);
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

test('release and source-import workflows cannot publish or push from a branch event', async () => {
  const release = await read('../.github/workflows/release.yml');
  const importer = await read('../.github/workflows/import-alpha05.yml');
  assert.match(release, /Titan release pipeline \(paused\)/);
  assert.match(release, /workflow_dispatch:/);
  assert.doesNotMatch(release, /^\s+push:/m);
  assert.doesNotMatch(release, /softprops\/action-gh-release|upload-artifact/i);
  assert.match(importer, /Titan source import \(paused\)/);
  assert.doesNotMatch(importer, /^\s+push:/m);
  assert.doesNotMatch(importer, /git push|contents:\s*write/i);
});

test('approved project file writes have a Windows-safe replacement and rollback path', () => {
  const apply = rust.slice(rust.indexOf('fn project_apply_staged_write'), rust.indexOf('fn project_rename_file'));
  assert.match(apply, /fs::rename\(&target, &displaced\)/);
  assert.match(apply, /fs::rename\(&displaced, &target\)/);
  assert.match(apply, /the original was restored/);
  assert.match(apply, /backup_file\(&root, &target, "approved-edit"\)/);
});

test('Titan identity and navigation icon files are bundled PNG assets', async () => {
  const files = [
    '../site/titan-mark.png',
    '../site/social-preview.png',
    '../native-app/frontend/public/assets/titan-icon-192.png',
    '../native-app/frontend/public/assets/titan-icon-512.png',
    '../native-app/frontend/public/assets/icons/home.png',
    '../native-app/frontend/public/assets/icons/chat.png',
    '../native-app/frontend/public/assets/icons/folder.png',
    '../native-app/frontend/public/assets/icons/models.png',
    '../native-app/frontend/public/assets/icons/tools.png',
    '../native-app/frontend/public/assets/icons/computer.png',
    '../native-app/frontend/public/assets/icons/memory.png',
    '../native-app/frontend/public/assets/icons/chart.png',
    '../native-app/frontend/public/assets/icons/settings.png',
  ];
  for (const file of files) {
    const stat = await import('node:fs/promises').then(fs => fs.stat(new URL(file, import.meta.url)));
    assert.ok(stat.size > 100, `${file} should be a real bundled image asset`);
  }
});
