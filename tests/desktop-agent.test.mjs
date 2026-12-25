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

test('hardware inventory reports only inference backends compiled into this target', () => {
  assert.match(rust, /fn detect_gpu_devices/);
  assert.match(rust, /physical_cpu_cores/);
  assert.match(rust, /logical_cpu_threads/);
  assert.match(rust, /used_memory_bytes/);
  assert.match(rust, /gpu_backend_status/);
  assert.match(rust, /let embedded_gpu_backend = cfg!/);
  assert.match(rust, /device\.inference_supported = embedded_gpu_backend/);
  assert.match(rust, /In-process llama\.cpp Vulkan \+ CPU backends/);
  assert.match(rust, /In-process llama\.cpp Metal \+ CPU backends/);
  assert.match(frontend, /id="gpu-offload"/);
  assert.match(frontend, /function getGpuOffloadDecision\(\)/);
  assert.match(frontend, /chooseGpuOffload/);
  assert.match(frontend, /gpuBackendStatus/);
  assert.match(frontend, /nGpuLayers:gpuDecision\.gpuLayers/);
});

test('local inference streams tokens through Tauri IPC and reconstructs partial tool calls', async () => {
  const embedded = await read('../native-app/frontend/src/embedded-runtime.js');
  assert.match(rust, /\.plugin\(tauri_plugin_llama_crab::init\(\)/);
  assert.match(embedded, /const PLUGIN = 'plugin:llama-crab'/);
  assert.match(embedded, /new Channel\(\)/);
  assert.match(embedded, /stream_chat_completion/);
  assert.match(embedded, /channel\.onmessage = \(chunk\)/);
  assert.match(embedded, /delta\.tool_calls/);
  assert.match(embedded, /mergeToolCall\(toolCalls, fragment\)/);
  assert.match(frontend, /createEmbeddedRuntime/);
  assert.match(frontend, /embeddedRuntime\.chat\(/);
  assert.match(frontend, /onContent:chunk/);
  assert.match(frontend, /streaming-cursor/);
});

test('generation cancellation uses the embedded llama-crab request ID', async () => {
  const embedded = await read('../native-app/frontend/src/embedded-runtime.js');
  assert.match(frontend, /id="stop-generation"/);
  assert.match(frontend, /new AbortController\(/);
  assert.match(frontend, /state\.nativeAbortController\?\.abort\(\)/);
  assert.match(embedded, /PLUGIN\}\|cancel/);
  assert.match(embedded, /sendCancel = \(\) =>/);
  assert.match(embedded, /signal\?\.addEventListener\('abort'/);
  assert.match(embedded, /requestId/);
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


test('native CI generates the official icons and compiles the embedded model runtime', async () => {
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  const nativeCheck = workflow.slice(workflow.indexOf('  native-check:'), workflow.indexOf('  build:'));
  assert.match(nativeCheck, /npm run build/);
  assert.match(nativeCheck, /npx tauri icon frontend\/public\/assets\/titan-icon-512\.png/);
  assert.match(nativeCheck, /cargo check --manifest-path/);
  assert.match(nativeCheck, /cargo test --manifest-path/);
  assert.match(workflow, /platform: windows-x86[\s\S]*platform: macos-arm64/);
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


test('Titan inference is embedded in the app and never launches a local model-server process', async () => {
  const embedded = await read('../native-app/frontend/src/embedded-runtime.js');
  assert.match(rust, /\.plugin\(tauri_plugin_llama_crab::init\(\)/);
  assert.match(rust, /fn resolve_model_path/);
  assert.doesNotMatch(rust, /llama-server|TcpListener::bind|async fn start_runtime/);
  assert.doesNotMatch(rust, /fn stop_runtime|async fn native_chat/);
  assert.match(frontend, /TITAN LOCAL ENGINE/);
  assert.match(frontend, /embeddedRuntime\.load\(/);
  assert.match(frontend, /embeddedRuntime\.unload\(/);
  assert.match(embedded, /const PLUGIN = 'plugin:llama-crab'/);
  assert.match(embedded, /load_model/);
  assert.doesNotMatch(frontend, /connectExternalRuntime\(/);
  assert.doesNotMatch(frontend, /discoverLocalRuntimes\(/);
});

test('Titan has no localhost inference bridge or external local-server discovery', () => {
  assert.doesNotMatch(rust, /127\.0\.0\.1:11434|127\.0\.0\.1:1234|external_runtime_spec|start_external_runtime/);
  assert.doesNotMatch(frontend, /connectExternalRuntime\(|discoverLocalRuntimes\(/);
  assert.doesNotMatch(rust, /process_chat_sse_line|TcpListener::bind/);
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

test('the agent task loop uses embedded Titan inference and the existing native tool system', () => {
  assert.match(frontend, /async function runAgentLoop/);
  assert.match(frontend, /runNativeChat\\(messages,buildAgentToolDefinitions\\(\\),effortProfile\\.maxTokens\\)/);
  assert.match(frontend, /executeTool\(name,args\)/);
  assert.match(frontend, /embeddedRuntime\.chat\(/);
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


test('LOW through ULTRA and ULTRA CODE change the actual local-agent budgets and workflow', () => {
  for (const mode of ['low','medium','high','extreme','rampage','ultra','ultra-code']) assert.match(frontend, new RegExp('value="'+mode+'"'));
  assert.match(frontend, /localStorage\.setItem\('titan-agent-effort'/);
  for (const mode of ['low','medium','high','extreme','rampage','ultra']) assert.match(frontend, new RegExp(mode+':\\{passes:'));
  assert.match(frontend, /'ultra-code':\{passes:32,maxTokens:8192/);
  assert.match(frontend, /ULTRA CODE CODING-AGENT MODE/);
  assert.match(frontend, /runNativeChat\\(messages,buildAgentToolDefinitions\\(\\),effortProfile\\.maxTokens\\)/);
  assert.match(frontend, /Never claim to execute a shell, terminal, build or test command/);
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


test('benchmark reports embedded inference usage and first-token timing from the in-process stream', () => {
  assert.match(frontend, /async function runBenchmarkRequest/);
  assert.match(frontend, /runNativeChat\\(messages,buildAgentToolDefinitions\\(\\),effortProfile\\.maxTokens\\)/);
  assert.match(frontend, /onFirstToken:\(\)=>\{firstTokenAt=performance\.now\(\);\}/);
  assert.match(frontend, /ttftMs:firstTokenAt===null\?null:firstTokenAt-started/);
  assert.match(frontend, /usage\.prompt_tokens/);
  assert.match(frontend, /usage\.completion_tokens/);
  assert.match(frontend, /embeddedRuntime\.chat\(/);
});

test('chat uses safe block Markdown and streams only the active message without repainting history', () => {
  assert.match(frontend, /import \{ renderMarkdown \} from '\.\/markdown\.js'/);
  assert.match(frontend, /function renderText\(text\)\{return renderMarkdown\(text\);\}/);
  assert.match(frontend, /function updateStreamingMessage\(\)/);
  assert.match(frontend, /function scheduleStreamingMessageRender\(\)/);
  const nativeChat = frontend.slice(frontend.indexOf('async function runNativeChat'), frontend.indexOf('async function runBenchmarkRequest'));
  assert.match(nativeChat, /onContent:chunk=>\{/);
  assert.match(nativeChat, /scheduleStreamingMessageRender\(\)/);
  assert.doesNotMatch(frontend, /listen\('titan-generation-chunk'/);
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

test('GPU loading uses embedded Vulkan or Metal and retries with CPU in Auto mode', () => {
  assert.ok(frontend.includes("import { chooseGpuOffload } from './gpu-offload.js';"));
  assert.match(frontend, /function getGpuOffloadDecision\(\)/);
  assert.match(frontend, /nGpuLayers:gpuDecision\.gpuLayers/);
  assert.match(frontend, /embeddedRuntime\.load\(modelArgs\)/);
  assert.match(frontend, /embeddedRuntime\.load\(\{\.\.\.modelArgs,nGpuLayers:0\}\)/);
  assert.match(frontend, /Embedded GPU allocation failed\. Retrying the same model with CPU inference/);
  assert.match(rust, /Embedded llama\.cpp Vulkan backend is compiled/);
  assert.match(rust, /Embedded llama\.cpp Metal backend is available/);
  assert.doesNotMatch(frontend, /isGpuRuntimeStartupError/);
});

test('startup never binds the removed Settings theme control and uses the top-bar theme toggle', () => {
  assert.doesNotMatch(frontend, /id="settings-theme-toggle"/);
  assert.doesNotMatch(frontend, /\$\(['"]settings-theme-toggle['"]\)\.addEventListener/);
  assert.match(frontend, /\$\('theme-toggle'\)\.addEventListener\('click',toggleTheme\)/);
});
