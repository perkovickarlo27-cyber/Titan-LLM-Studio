import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('Titan reports graphics inventory separately from generation capability', async () => {
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.match(rust, /fn detect_gpu_devices\(\)/);
  assert.match(rust, /let gpu_devices = detect_gpu_devices\(\)/);
  assert.doesNotMatch(rust, /gpu_runtime_binary|runtime_matches_gpu|list_runtime_devices|inference_supported/);
  assert.match(frontend, /const graphicsDevices=hardware\?\.gpuDevices\|\|\[\]/);
  assert.match(frontend, /No GPU detected/);
  assert.match(frontend, /Native token-generation kernels are not active/);
});

test('the desktop does not expose Vulkan, Metal or GPU-offload choices before native kernels exist', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const rust = await read('../native-app/src-tauri/src/lib.rs');
  const cargo = await read('../native-app/src-tauri/Cargo.toml');
  assert.doesNotMatch(frontend, /id="gpu-offload"|getGpuOffloadDecision|chooseGpuOffload|gpuBackendStatus/);
  assert.doesNotMatch(rust, /VULKAN_SDK|GGML_VULKAN|GGML_METAL|llama-server|llama\.cpp/i);
  assert.doesNotMatch(cargo, /vulkan|llama|metal/i);
});
