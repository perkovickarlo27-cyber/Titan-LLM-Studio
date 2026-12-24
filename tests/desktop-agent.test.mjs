import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [rust, frontend, css] = await Promise.all([
  read('../native-app/src-tauri/src/lib.rs'),
  read('../native-app/frontend/src/main.js'),
  read('../native-app/frontend/src/style.css'),
]);




test('model search folder settings use a Windows-safe replacement path and reject broad roots', () => {
  assert.match(rust, /fn save_model_search_folders/);
  assert.match(rust, /let backup = path\.with_extension\("json\.previous"\)/);
  assert.match(rust, /fs::rename\(&path, &backup\)/);
  assert.match(rust, /fs::rename\(&backup, &path\)/);
  assert.match(rust, /let is_filesystem_root = path\.file_name\(\)\.is_none\(\)/);
  assert.match(rust, /let is_home_root/);
});

test('custom model folders cannot target an entire drive or home directory', () => {
  assert.match(rust, /is_filesystem_root/);
  assert.match(rust, /is_home_root/);
  assert.match(rust, /Choose a model-specific folder/);
  assert.match(rust, /up to 12 additional local model search folders/);
});


test('Ollama discovery displays the manifest model name rather than the opaque blob hash', () => {
  assert.match(rust, /model\.display_name = label\.clone\(\)/);
  assert.match(rust, /format!\("Ollama · \{label\}"\)/);
  assert.match(rust, /name\.starts_with\("\.local-"\)/);
});

test('local model discovery covers LM Studio folders, Hugging Face cache and Ollama GGUF blobs', () => {
  assert.match(rust, /fn scan_local_models/);
  assert.match(rust, /\.lmstudio\/models/);
  assert.match(rust, /\.cache\/lm-studio\/models/);
  assert.match(rust, /\.cache\/huggingface\/hub/);
  assert.match(rust, /\.ollama\/models\/manifests/);
  assert.match(rust, /scan_ollama_manifests/);
  assert.match(rust, /application\/vnd\.ollama\.image\.model/);
  assert.match(rust, /image\.adapter/);
  assert.match(rust, /fn add_model_search_folder/);
  assert.match(rust, /fn import_discovered_model/);
  assert.match(rust, /local_discovered_models/);
  assert.match(frontend, /id="scan-local-models"/);
  assert.match(frontend, /id="add-model-folder"/);
  assert.match(frontend, /invoke\('scan_local_models'/);
  assert.match(frontend, /invoke\('import_discovered_model'/);
  assert.match(frontend, /local_model_discover/);
  assert.match(frontend, /local_model_import/);
});

test('Hugging Face discovery uses public Hub endpoints and does not require provider keys', () => {
  assert.match(rust, /fn hf_search_models/);
  assert.match(rust, /https:\/\/huggingface\.co\/api\/models/);
  assert.match(rust, /fn hf_model_files/);
  assert.match(rust, /https:\/\/huggingface\.co\/api\/models\/\{owner\}\/\{model\}\/tree\/main/);
  assert.match(rust, /This Hugging Face repository is private or gated/);
  assert.doesNotMatch(rust, /HUGGINGFACE_TOKEN|HF_API_KEY|hf_.*bearer_auth/i);
});


test('Hugging Face downloads recover their partial state after Titan restarts', () => {
  assert.match(rust, /fn download_metadata_path/);
  assert.match(rust, /fn persist_download_metadata/);
  assert.match(rust, /serde_json::to_vec_pretty\(info\)/);
  assert.match(rust, /fn list_hf_downloads\(app: AppHandle/);
  assert.match(rust, /Recovered after Titan restarted/);
  assert.match(rust, /recovered\.downloaded_bytes = partial_size/);
  assert.match(rust, /fn resume_hf_download/);
  assert.match(rust, /let metadata_path = temporary_path\.with_extension\("json"\)/);
  assert.match(rust, /active_count >= 3/);
  assert.match(rust, /Resume will restart the download/);
});

test('GGUF download is streamed to a temporary file and verifies the GGUF header before installation', () => {
  assert.match(rust, /fn download_hf_model_file/);
  assert.match(rust, /Range/);
  assert.match(rust, /fn verify_gguf_magic/);
  assert.match(rust, /b"GGUF"/);
  assert.match(rust, /\.hf-\{id\}\.part/);
  assert.match(rust, /fs::rename\(&temporary_path, &final_path\)/);
  assert.match(rust, /fn pause_hf_download/);
  assert.match(rust, /fn resume_hf_download/);
  assert.match(rust, /fn cancel_hf_download/);
});


test('Hugging Face downloads require a real file size, verify disk headroom and cap concurrency', () => {
  assert.match(rust, /fn available_disk_bytes/);
  assert.match(rust, /fn validate_download_space/);
  assert.match(rust, /saturating_add\(buffer\)/);
  assert.match(rust, /active_count >= 3/);
  assert.match(rust, /expected_size_bytes/);
  assert.match(frontend, /data-download-hf-size=/);
  assert.match(frontend, /expectedSizeBytes/);
  assert.match(frontend, /cannot be downloaded safely/);
});

test('hardware inventory distinguishes detected GPUs from actual inference support', () => {
  assert.match(rust, /fn detect_gpu_devices/);
  assert.match(rust, /physical_cpu_cores/);
  assert.match(rust, /logical_cpu_threads/);
  assert.match(rust, /used_memory_bytes/);
  assert.match(rust, /gpu_backend_status/);
  assert.match(rust, /inference_supported: false/);
  assert.match(rust, /fn runtime_binary_named/);
  assert.match(rust, /fn gpu_runtime_binary/);
  assert.match(rust, /fn list_runtime_devices/);
  assert.match(rust, /fn runtime_matches_gpu/);
  assert.match(rust, /if requested_gpu_layers > 0/);
  assert.match(frontend, /id="gpu-offload"/);
  assert.match(frontend, /function getGpuOffloadDecision\(\)/);
  assert.match(frontend, /chooseGpuOffload/);
  assert.match(frontend, /gpuBackendStatus/);
  assert.match(frontend, /gpuLayers:/);
  assert.match(frontend, /supportedGpus/);
});


test('local inference streams tokens live and still reconstructs native tool calls', () => {
  assert.match(rust, /fn process_chat_sse_line/);
  assert.match(rust, /"stream":true/);
  assert.match(rust, /response\.bytes_stream\(\)/);
  assert.match(rust, /app\.emit\("titan-generation-chunk"/);
  assert.match(rust, /delta\.get\("tool_calls"\)/);
  assert.match(rust, /record\["function"\]\["arguments"\]/);
  assert.match(rust, /tool_calls\.into_iter\(\)/);
  assert.match(frontend, /import \{ listen \} from '@tauri-apps\/api\/event'/);
  assert.match(frontend, /listen\('titan-generation-chunk'/);
  assert.match(frontend, /streamingText\+=payload\.content/);
  assert.match(frontend, /streaming-cursor/);
});

test('the local inference request can be cancelled by a dedicated native command', () => {
  assert.match(rust, /async fn native_chat\([\s\S]*generation_id: Option<String>/);
  assert.match(rust, /tokio::select!/);
  assert.match(rust, /fn cancel_native_chat/);
  assert.match(frontend, /id="stop-generation"/);
  assert.match(frontend, /invoke\('cancel_native_chat'/);
  assert.match(frontend, /generationId:state\.currentGenerationId/);
});

test('the model library exposes Discover, Installed and Downloads with real native commands', () => {
  for (const tab of ['discover', 'installed', 'downloads']) {
    assert.match(frontend, new RegExp('data-model-tab="' + tab + '"'));
    assert.match(frontend, new RegExp('id="model-tab-' + tab + '"'));
  }
  assert.match(frontend, /invoke\('hf_search_models'/);
  assert.match(frontend, /invoke\('hf_model_files'/);
  assert.match(frontend, /invoke\('download_hf_model_file'/);
  assert.match(frontend, /invoke\('list_hf_downloads'/);
  assert.match(frontend, /data-pause-download/);
  assert.match(frontend, /data-resume-download/);
  assert.match(frontend, /data-cancel-download/);
});

test('project file editor uses side-by-side staged review and native hash-bound approval', () => {
  assert.match(frontend, /id="preview-editor"/);
  assert.match(frontend, /async function saveProjectFile/);
  assert.match(frontend, /id="project-change-review"/);
  assert.match(frontend, /function stageAndReviewProjectWrite/);
  assert.match(frontend, /invoke\('project_stage_write_file'/);
  assert.match(frontend, /invoke\('project_apply_staged_write'/);
  assert.match(frontend, /invoke\('project_discard_staged_write'/);
  assert.match(frontend, /async function renameProjectFile/);
  assert.match(frontend, /async function deleteProjectFile/);
  assert.match(frontend, /async function createProjectFolder/);
  assert.match(rust, /fn safe_relative/);
  assert.match(rust, /fn project_stage_write_file/);
  assert.match(rust, /fn project_apply_staged_write/);
});



test('skipping the Titan OS intro reveals Home rather than dropping into an unconfigured chat', () => {
  assert.match(frontend, /id="intro-skip"/);
  assert.match(frontend, /\$\('intro-skip'\)\?\.addEventListener\('click',\(\)=>dismissIntro\('home'\)\)/);
  assert.match(frontend, /function dismissIntro\(destination='home'\)/);
  assert.match(frontend, /showView\(destination\)/);
});

test('startup intro reveals the real local dashboard instead of an empty chat page', () => {
  assert.match(frontend, /class="view active" id="view-home"/);
  assert.match(frontend, /data-view="home"/);
  assert.match(frontend, /TITAN LOCAL AI STUDIO/);
  assert.match(frontend, /id="dashboard-model-count"/);
  assert.match(frontend, /id="dashboard-cpu"/);
  assert.match(frontend, /id="dashboard-memory"/);
  assert.match(frontend, /id="dashboard-gpu"/);
  assert.match(frontend, /function renderDashboard/);
  assert.match(frontend, /data-dashboard-action="discover"/);
  assert.match(frontend, /showView\('home'\)/);
});


test('native-check generates the official application icons before cargo check', async () => {
  const workflow = await read('../.github/workflows/release.yml');
  assert.match(workflow, /Build the production desktop frontend[\s\S]*npx tauri icon frontend\/public\/assets\/titan-icon-512\.png[\s\S]*cargo check --manifest-path/);
});


test('Titan stores multiple conversation sessions locally and can resume or delete one', () => {
  assert.match(frontend, /titan-conversations/);
  assert.match(frontend, /titan-active-conversation/);
  assert.match(frontend, /function persistConversations/);
  assert.match(frontend, /function loadConversationState/);
  assert.match(frontend, /function openConversation/);
  assert.match(frontend, /function deleteConversation/);
  assert.match(frontend, /function startNewConversation/);
  assert.match(frontend, /id="conversation-history"/);
  assert.match(frontend, /data-open-conversation/);
  assert.match(frontend, /data-delete-conversation/);
  assert.doesNotMatch(frontend, /messages:state\.messages\.slice\(-20\)/);
  assert.doesNotMatch(frontend, /content:String\(message\.content\|\|'\'\)\.slice\(0,4000\)/);
  assert.match(frontend, /does not delete project files or models/);
});

test('desktop uses persistent light/dark themes and the Titan OS intro sequence', () => {
  assert.match(frontend, /function toggleTheme/);
  assert.match(frontend, /localStorage\.setItem\('titan-theme'/);
  assert.match(frontend, /TITAN LLM STUDIO/);
  assert.match(frontend, /function playDesktopBrandIntro/);
  assert.match(css, /body\[data-theme="dark"\]/);
  assert.match(css, /@keyframes titan-os-title/);
  assert.match(css, /@keyframes titan-os-logo/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\.topbar\s*\{[^}]*backdrop-filter:\s*none/s);
});


test('Titan desktop presents its managed local inference engine without external server controls', () => {
  assert.match(rust, /fn start_runtime/);
  assert.match(rust, /\.arg\("--host"\)\.arg\("127\.0\.0\.1"\)/);
  assert.match(rust, /\.arg\("--api-key"\)\.arg\(&token\)/);
  assert.match(rust, /base_url: format!\("http:\/\/127\.0\.0\.1:\{port\}"\)/);
  assert.match(frontend, /TITAN LOCAL ENGINE/);
  assert.doesNotMatch(frontend, /Existing local runtimes/);
  assert.doesNotMatch(frontend, /connectExternalRuntime\(/);
  assert.doesNotMatch(frontend, /discoverLocalRuntimes\(/);
});

test('Titan starts a bundled local GGUF runtime and exposes only a loopback API', () => {
  assert.match(rust, /fn runtime_binary\(/);
  assert.match(rust, /async fn start_runtime\(/);
  assert.match(rust, /Uuid::new_v4\(\)\.to_string\(\)/);
  assert.match(rust, /format!\("http:\/\/127\.0\.0\.1:\{port\}"\)/);
  assert.doesNotMatch(rust, /11434|1234|external_runtime_spec|start_external_runtime/);
  assert.doesNotMatch(frontend, /connectExternalRuntime\(|discoverLocalRuntimes\(/);
});
test('Windows GPU inventory supplements 32-bit WMI AdapterRAM with DxDiag dedicated and shared memory', () => {
  assert.match(rust, /fn read_dxdiag_gpu_memory/);
  assert.match(rust, /fn parse_dxdiag_memory_report/);
  assert.match(rust, /fn parse_dxdiag_memory_value/);
  assert.match(rust, /AdapterRAM is a 32-bit WMI value/);
  assert.match(rust, /shared_memory_bytes/);
  assert.match(frontend, /shared memory/);
});

test('hardware inventory measures CPU usage over two samples and reports Titan process RAM', () => {
  assert.match(rust, /system\.refresh_cpu_usage\(\);[\s\S]{0,100}thread::sleep\(Duration::from_millis\(180\)\);[\s\S]{0,80}system\.refresh_cpu_usage\(\)/);
  assert.match(rust, /process_memory_bytes/);
  assert.match(frontend, /Titan process memory/);
});


test('Titan Agent exposes real task progress and records native tool execution outcomes', () => {
  assert.match(frontend, /id="agent-activity"/);
  assert.match(frontend, /function addAgentStep/);
  assert.match(frontend, /function updateAgentStep/);
  assert.match(frontend, /function renderAgentActivity/);
  assert.match(frontend, /Native tool returned successfully/);
  assert.match(frontend, /state\.agentWorking=false/);
  assert.match(frontend, /agentToolLabel/);
});

test('the agent task loop uses the Titan-managed local runtime and native tools', () => {
  assert.match(frontend, /async function runAgentLoop/);
  assert.match(frontend, /native_chat/);
  assert.match(frontend, /executeTool\(name,args\)/);
  assert.doesNotMatch(frontend, /local_runtime_discover/);
});

test('sidebar exposes separate installed-model and downloads workspaces', () => {
  assert.match(frontend, /data-model-tab-nav="installed"/);
  assert.match(frontend, /data-model-tab-nav="downloads"/);
  assert.match(frontend, /id="top-model-chip"/);
});


test('model subnavigation activates only the selected Discover, Installed or Downloads item', () => {
  assert.match(frontend, /view==='models'\?tab===state\.activeModelTab/);
  assert.match(frontend, /button\.dataset\.modelTabNav===tab/);
  assert.match(frontend, /data-model-tab-nav="discover"/);
  assert.match(frontend, /data-model-tab-nav="installed"/);
  assert.match(frontend, /data-model-tab-nav="downloads"/);
});


test('public Hugging Face model cards are read through a real anonymous README endpoint', () => {
  assert.match(rust, /fn hf_model_card/);
  assert.match(rust, /https:\/\/huggingface\.co\/\{owner\}\/\{model\}\/raw\/main\/README\.md/);
  assert.match(rust, /512 \* 1024/);
  assert.match(rust, /private or gated/);
  assert.match(frontend, /id="hf-readme-open"/);
  assert.match(frontend, /invoke\('hf_model_card'/);
  assert.match(frontend, /hf_model_card/);
});


test('Titan exposes the exact number of native agent tools including Hugging Face model cards', () => {
  const toolsBlock = frontend.match(/const TOOL_DEFS = \[([\s\S]*?)\]\.map/);
  assert.ok(toolsBlock);
  assert.equal((toolsBlock[1].match(/^\s*\['[a-z_]+',/gm)||[]).length, 30);
  assert.match(toolsBlock[1], /\['project_run_task',/);
  assert.match(frontend, /id="tools-toggle"[\s\S]*?<span class="tool-count">30<\/span>/);
});


test('Effort controls the local-agent budget while UltraCode is a separate workflow mode', () => {
  const effortSelect = frontend.match(/<select id="agent-effort"[\s\S]*?<\/select>/)?.[0] || '';
  for (const value of ['low','medium','high','extreme','rampage','ultra']) assert.ok(effortSelect.includes('value="'+value+'"'));
  assert.ok(!effortSelect.includes('ultra-code'));
  assert.match(frontend, /<select id="agent-mode"[\s\S]*?value="ultra-code"/);
  assert.match(frontend, /localStorage\.setItem\('titan-agent-effort'/);
  assert.match(frontend, /localStorage\.setItem\('titan-agent-mode'/);
  for (const mode of ['low','medium','high','extreme','rampage','ultra']) assert.match(frontend, new RegExp(mode+':\\{passes:'));
  assert.match(frontend, /codingMode=state\.mode==='ultra-code'/);
  assert.match(frontend, /ULTRACODE MODE:/);
  assert.match(frontend, /maxTokens:effortProfile\.maxTokens/);
  assert.match(frontend, /Do not claim terminal, build or test execution/);
});
test('desktop startup intro plays on each cold launch and has a complete animated identity sequence', () => {
  assert.match(frontend, /function playDesktopBrandIntro\(replay=false\)/);
  assert.doesNotMatch(frontend, /if\(seen&&!replay\)/);
  assert.match(frontend, /os-intro-progress/);
  assert.match(css, /@keyframes titan-intro-progress/);
  assert.match(css, /os-intro-kicker/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});

test('desktop final visual system removes remote stock photography and uses a consistent monochrome workspace', () => {
  assert.match(css, /Titan desktop — calm, editorial workspace system/);
  assert.match(css, /\.dashboard-primary\{position:relative;min-height:260px/);
  assert.match(css, /background:#f3f3f0/);
  assert.match(css, /\.effort-control select\{min-width:135px/);
});


test('benchmark reports the actual runtime backend and uses streamed token timing', () => {
  assert.match(frontend, /listen\('titan-generation-chunk'/);
  assert.match(frontend, /payload\.generationId===generationId/);
  assert.match(frontend, /ttftMs:firstTokenAt===null\?null:firstTokenAt-started/);
  assert.match(frontend, /usage\.prompt_tokens/);
  assert.match(frontend, /usage\.completion_tokens/);
  assert.match(frontend, /state\.hardware\?\.gpuBackendStatus/);
  assert.doesNotMatch(frontend, /gpu_backend_status/);
  assert.match(frontend, /1 warm-up \+ 3 measured local requests/);
});


test('chat uses safe block Markdown and streams only the active message without repainting history', () => {
  assert.match(frontend, /import \{ renderMarkdown \} from '\.\/markdown\.js'/);
  assert.match(frontend, /function renderText\(text\)\{return renderMarkdown\(text\);\}/);
  assert.match(frontend, /function updateStreamingMessage\(\)/);
  assert.match(frontend, /function scheduleStreamingMessageRender\(\)/);
  const init = frontend.slice(frontend.indexOf('async function init()'));
  const streamListener = init.slice(init.indexOf("await listen('titan-generation-chunk'"), init.indexOf("applyTheme("));
  assert.match(streamListener, /scheduleStreamingMessageRender\(\)/);
  assert.doesNotMatch(streamListener, /renderMessages\(\)/);
});


test('hardware profile access follows the native camelCase serialization contract', () => {
  assert.match(frontend, /hardware\?\.cpuName/);
  assert.match(frontend, /hardware\?\.availableMemoryBytes/);
  assert.match(frontend, /hardware\?\.gpuDevices/);
  assert.match(frontend, /gpu\.inferenceSupported/);
  assert.doesNotMatch(frontend, /gpu\.inference_supported/);
  assert.match(frontend, /gpuBackendStatus/);
  assert.doesNotMatch(frontend, /hardware\?\.cpu_name|hardware\?\.available_memory_bytes|hardware\?\.gpu_devices/);
});

test('GPU full offload is selected through a VRAM safety estimator, never a UI magic number', () => {
  assert.ok(frontend.includes("import { chooseGpuOffload, isGpuRuntimeStartupError } from './gpu-offload.js';"));
  assert.match(frontend, /function getGpuOffloadDecision\(\)/);
  assert.match(frontend, /gpuLayers:gpuDecision\.gpuLayers/);
  assert.match(frontend, /updateGpuBackendNote\(\)/);
  assert.doesNotMatch(frontend, /return \(available\?999:0\)/);
});


test('startup never binds the removed Settings theme control and uses the top-bar theme toggle', () => {
  assert.doesNotMatch(frontend, /id="settings-theme-toggle"/);
  assert.doesNotMatch(frontend, /\$\(['"]settings-theme-toggle['"]\)\.addEventListener/);
  assert.match(frontend, /\$\('theme-toggle'\)\.addEventListener\('click',toggleTheme\)/);
});
