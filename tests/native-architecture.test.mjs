import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async p => readFile(new URL(p, import.meta.url), 'utf8');
const rust = await read('../native-app/src-tauri/src/lib.rs');
const frontend = await read('../native-app/frontend/src/main.js');
const cargo = await read('../native-app/src-tauri/Cargo.toml');

test('Tauri app has a mobile library entry point and is not main.rs-only', async () => {
  assert.match(rust, /#\[cfg_attr\(mobile, tauri::mobile_entry_point\)\]/);
  assert.match(rust, /pub fn run\(\)/);
  assert.match(cargo, /crate-type = \["staticlib", "cdylib", "rlib"\]/);
});

test('Titan no longer depends on an external Ollama server or its model cache', () => {
  assert.doesNotMatch(rust, /ollama|11434/i);
  assert.doesNotMatch(frontend, /ollama|11434/i);
});

test('native inference server binds only to loopback and uses a random token and free port', () => {
  assert.match(rust, /Uuid::new_v4\(\)\.to_string\(\)/);
  assert.match(rust, /TcpListener::bind\(\("127\.0\.0\.1", 0\)\)/);
  assert.match(rust, /\.arg\("127\.0\.0\.1"\)/);
  assert.doesNotMatch(rust, /\.arg\("0\.0\.0\.0"\)/);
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

test('llama.cpp build scripts use the pinned stable tag by default', async () => {
  const shell = await read('../scripts/build-llama-runtime.sh');
  const windows = await read('../scripts/build-llama-runtime.ps1');
  const android = await read('../scripts/build-llama-android.sh');
  assert.match(shell, /LLAMA_CPP_REF:-v1\.2\.0/);
  assert.match(windows, /else \{ 'v1\.2\.0' \}/);
  assert.match(android, /LLAMA_CPP_REF:-v1\.2\.0/);
  assert.doesNotMatch(shell + windows + android, /else[^\n]*master/);
});


test('Linux runtime dependency verification includes the bundled Vulkan loader directory', async () => {
  const shell = await read('../scripts/build-llama-runtime.sh');
  assert.match(shell, /LD_LIBRARY_PATH="\$OUT\$\{LD_LIBRARY_PATH:\+:\$LD_LIBRARY_PATH\}" ldd "\$OUT\/\$RUNTIME_FILE"/);
  assert.match(shell, /cp -L "\$LOADER" "\$OUT\/libvulkan\.so\.1"/);
});

test('build scripts preserve the upstream llama.cpp license in installer resources', async () => {
  const shell = await read('../scripts/build-llama-runtime.sh');
  const windows = await read('../scripts/build-llama-runtime.ps1');
  const android = await read('../scripts/build-llama-android.sh');
  assert.match(shell, /llama\.cpp-LICENSE\.txt/);
  assert.match(windows, /llama\.cpp-LICENSE\.txt/);
  assert.match(android, /llama\.cpp-LICENSE\.txt/);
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
  assert.match(frontend, /if\(automatic\)\{\$\('runtime-status'\)\.textContent='Warm start skipped:/);
  assert.match(frontend, /if\(!confirm\(warning\)\)return/);
});

test('the user-supplied Titan brain-to-processor mark is present in website and native identity assets', async () => {
  const files = [
    '../site/titan-mark.png', '../site/social-preview.png',
    '../native-app/frontend/public/assets/titan-icon-192.png',
    '../native-app/frontend/public/assets/titan-icon-512.png',
  ];
  for (const file of files) {
    const stat = await import('node:fs/promises').then(fs => fs.stat(new URL(file, import.meta.url)));
    assert.ok(stat.size > 1000, `${file} should be a real generated image asset`);
  }
});
