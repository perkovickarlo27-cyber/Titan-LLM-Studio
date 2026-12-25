import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { safeExternalDownloadUrl } from '../site/download-safety.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const repo = 'https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/';

test('download safety accepts only canonical Titan GitHub release assets', () => {
  const valid = `${repo}v11.0.0/Titan.LLM.Studio_11.0.0_aarch64.dmg`;
  assert.equal(safeExternalDownloadUrl(valid), valid);
  assert.equal(safeExternalDownloadUrl('https://attacker.example/Titan.exe'), '#');
  assert.equal(safeExternalDownloadUrl('https://github.com/other/repo/releases/download/v1.0.0/file.exe'), '#');
  assert.equal(safeExternalDownloadUrl(`${valid}?redirect=https://attacker.example`), '#');
  assert.equal(safeExternalDownloadUrl(valid.replace('https://github.com/', 'https://user@github.com/')), '#');
  assert.equal(safeExternalDownloadUrl('javascript:alert(1)'), '#');
});

test('Apple Silicon is published only against the exact release asset and GitHub SHA-256 digest', async () => {
  const manifest = JSON.parse(await read('../site/release-manifest.json'));
  const asset = manifest.assets['macos-arm64'];
  assert.equal(manifest.version, '11.0.0');
  assert.equal(asset.name, 'Titan.LLM.Studio_11.0.0_aarch64.dmg');
  if (asset.status === 'published') {
    assert.equal(asset.url, `${repo}v11.0.0/${asset.name}`);
    assert.ok(asset.size);
    assert.match(asset.sha256, /^[a-f0-9]{64}$/);
  } else {
    // The download site must stay disabled until the real release and
    // its matching checksum sidecar have been verified.
    assert.equal(asset.status, 'not-published');
    assert.equal(asset.url, '');
    assert.equal(asset.sha256, '');
  }
});

test('website uses manifest availability for Apple Silicon and has no stale alpha fallback', async () => {
  const js = await read('../site/site.js');
  const html = await read('../site/index.html');
  assert.match(js, /'macos-arm64'/);
  assert.doesNotMatch(js, /const comingSoon = key === 'macos-arm64'/);
  assert.doesNotMatch(js, /manifest = \{ version: '3\.0\.0-alpha\.6'/);
  assert.doesNotMatch(js, /node\.dataset\.releaseState === 'macos-arm64'/);
  assert.match(html, /data-platform="macos-arm64"/);
  assert.doesNotMatch(html, /macOS Apple Silicon<\/b><small>ARM64 · coming soon/);
  assert.doesNotMatch(html, /VERSION 3\.0\.0-ALPHA\.6/);
});

test('release sync validates version and checksum digest without hard-coding Apple Silicon as unavailable', async () => {
  const script = await read('../scripts/sync-release-manifest.mjs');
  assert.match(script, /macos-arm64/);
  assert.doesNotMatch(script, /key === 'macos-arm64'[\s\S]{0,500}status: 'coming_soon'/);
  assert.match(script, /release\.tag_name/);
  assert.match(script, /asset\.digest/);
  assert.match(script, /version mismatch|does not match.*version/i);
});

test('native model import rejects non-GGUF content before finalizing the imported file', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const finish = rust.slice(rust.indexOf('fn finish_model_import'), rust.indexOf('fn abort_model_import'));
  assert.match(finish, /verify_gguf_magic\(&transfer\.temporary_path\)/);
  assert.ok(finish.indexOf('verify_gguf_magic') < finish.indexOf('fs::rename'));
  assert.match(rust, /does not contain a GGUF header/i);
});

test('project writes cannot replace a binary file with UTF-8 text', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const stage = rust.slice(rust.indexOf('fn project_stage_write_file'), rust.indexOf('fn project_discard_staged_write'));
  assert.match(stage, /is_text_file_path\(&relative\)/);
  assert.match(rust, /fn is_text_file_path/);
  assert.match(rust, /binary files cannot be staged as text/i);
  assert.doesNotMatch(rust, /fn project_write_file\(/);
});

test('project discovery exposes safe dot-config while keeping repository internals and secrets hidden', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  assert.match(rust, /fn should_skip_project_entry/);
  assert.match(rust, /\.github/);
  assert.match(rust, /\.gitignore/);
  assert.match(rust, /\.env\.example/);
  assert.match(rust, /\.env\.sample/);
  assert.match(rust, /\.git/);
  assert.match(rust, /\.titan-backups/);
});

test('memory corruption is recovered without aborting desktop startup', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(frontend, /function loadMemoryState/);
  assert.match(frontend, /state\.memory=loadMemoryState\(\)/);
  assert.match(frontend, /function persistMemory/);
});

test('conversation persistence keeps full message bodies and does not silently cap history', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const persist = frontend.slice(frontend.indexOf('function persistConversations'), frontend.indexOf('function loadConversationState'));
  const load = frontend.slice(frontend.indexOf('function loadConversationState'), frontend.indexOf('function renderConversationHistory'));
  assert.doesNotMatch(persist, /slice\(-20\)/);
  assert.doesNotMatch(persist, /slice\(0,4000\)/);
  assert.doesNotMatch(persist, /conversations\.slice\(0,20\)/);
  assert.doesNotMatch(load, /slice\(0,20\)|slice\(-20\)/);
});

test('agent file writes use a side-by-side review and a content-hash-bound native approval', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /struct StagedProjectChange/);
  assert.match(rust, /pending_project_changes/);
  assert.match(rust, /fn project_stage_write_file/);
  assert.match(rust, /fn project_apply_staged_write/);
  assert.equal(rust.includes('fn project_write_file('), false);
  assert.equal(rust.includes('            project_write_file,'), false);
  assert.match(rust, /approved_sha256/);
  assert.match(rust, /original_sha256/);
  const apply = rust.slice(rust.indexOf('fn project_apply_staged_write'), rust.indexOf('fn project_write_file'));
  assert.match(apply, /pending_project_changes[\s\S]{0,400}\.remove\(&operation_id\)/);
  assert.match(apply, /approval_hash_matches/);
  assert.match(apply, /original_file_hash_matches/);
  assert.match(rust, /fn staged_approval_rejects_tampered_content_and_changed_original_files/);
  assert.match(rust, /project_stage_write_file[\s\S]*project_apply_staged_write/);
  assert.match(frontend, /id="project-change-review"/);
  assert.match(frontend, /function reviewProjectChange/);
  assert.match(frontend, /Current file/);
  assert.match(frontend, /Proposed change/);
  assert.match(frontend, /invoke\('project_stage_write_file'/);
  assert.match(frontend, /invoke\('project_apply_staged_write'/);
  const tool = frontend.slice(frontend.indexOf('async function executeTool'), frontend.indexOf('function renderMemory'));
  const confirmOnly = tool.slice(tool.indexOf('const confirmOnly'), tool.indexOf('switch(name)'));
  assert.doesNotMatch(confirmOnly, /project_create_file|project_edit_file/);
  assert.match(confirmOnly, /project_rename_file/);
  assert.match(confirmOnly, /project_delete_file/);
  assert.ok(tool.includes('stageAndReviewProjectWrite(args.path,args.content,true)'));
  assert.ok(tool.includes('stageAndReviewProjectWrite(args.path,args.content,false)'));
});

test('project backups are listed with integrity metadata and restored inside the selected project only', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /fn backup_relative_parts/);
  assert.match(rust, /fn sha256_file/);
  assert.match(rust, /fn project_list_backups/);
  assert.match(rust, /fn project_restore_backup/);
  assert.match(rust, /expected_sha256/);
  assert.match(rust, /MAX_BACKUP_RESTORE_BYTES/);
  assert.match(rust, /backup_file\(&root, &target, "before-restore"\)/);
  assert.match(frontend, /id="toggle-project-backups"/);
  assert.match(frontend, /id="project-backups-panel"/);
  assert.match(frontend, /function refreshProjectBackups/);
  assert.match(frontend, /invoke\('project_list_backups'/);
  assert.match(frontend, /invoke\('project_restore_backup'/);
  assert.match(frontend, /Current file will be backed up before restore/);
});

test('project task runner exposes only approved fixed tasks without a shell or arbitrary arguments', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /fn project_task_spec/);
  assert.match(rust, /fn project_run_task/);
  assert.match(rust, /PROJECT_TASK_TIMEOUT/);
  assert.match(rust, /PROJECT_TASK_OUTPUT_LIMIT/);
  assert.match(rust, /env_clear\(\)/);
  assert.match(rust, /Stdio::piped\(\)/);
  const runner = rust.slice(rust.indexOf('fn project_task_spec'), rust.indexOf('fn root_path'));
  assert.ok(runner.includes('Command::new(spec.program)'));
  assert.doesNotMatch(runner, /Command::new\(["'](?:sh|bash|powershell|cmd(?:\.exe)?)["']/i);
  assert.match(frontend, /project_run_task/);
  assert.match(frontend, /project task/);
  assert.match(frontend, /This will execute project code under your user account/);
  assert.match(frontend, /confirm\(/);
  assert.match(frontend, /invoke\('project_run_task'/);
});
