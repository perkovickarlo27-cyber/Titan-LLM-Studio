import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseGpuOffload, isGpuRuntimeStartupError } from '../native-app/frontend/src/gpu-offload.js';

const gib=1024*1024*1024;
const gpu=(overrides={})=>({
  name:'Test GPU',
  inferenceSupported:true,
  dedicatedMemoryBytes:8*gib,
  sharedMemoryBytes:8*gib,
  ...overrides
});

test('Auto uses full GPU offload only when the conservative working set fits with reserve',()=>{
  const decision=chooseGpuOffload({
    choice:'auto',
    modelBytes:3*gib,
    contextTokens:8192,
    gpuDevices:[gpu()],
    availableMemoryBytes:16*gib
  });
  assert.equal(decision.mode,'gpu');
  assert.equal(decision.gpuLayers,999);
  assert.equal(decision.deviceName,'Test GPU');
  assert.ok(decision.usableBytes<decision.capacityBytes);
  assert.ok(decision.estimatedBytes<=decision.usableBytes);
});

test('Auto falls back to CPU when model working set does not fit reported VRAM',()=>{
  const decision=chooseGpuOffload({
    choice:'auto',
    modelBytes:6*gib,
    contextTokens:8192,
    gpuDevices:[gpu()],
    availableMemoryBytes:16*gib
  });
  assert.equal(decision.mode,'cpu');
  assert.equal(decision.gpuLayers,0);
  assert.match(decision.message,/does not fit the safe GPU budget/);
});

test('explicit GPU choice refuses an unsafe full offload instead of guessing layer count',()=>{
  const decision=chooseGpuOffload({
    choice:'gpu',
    modelBytes:6*gib,
    contextTokens:8192,
    gpuDevices:[gpu()],
    availableMemoryBytes:16*gib
  });
  assert.equal(decision.mode,'unavailable');
  assert.equal(decision.gpuLayers,0);
  assert.match(decision.error,/does not fit the safe GPU budget/);
});

test('shared-memory GPUs use the smaller of reported shared memory and free system memory',()=>{
  const decision=chooseGpuOffload({
    choice:'auto',
    modelBytes:3*gib,
    contextTokens:4096,
    gpuDevices:[gpu({dedicatedMemoryBytes:null,sharedMemoryBytes:12*gib})],
    availableMemoryBytes:8*gib
  });
  assert.equal(decision.mode,'gpu');
  assert.equal(decision.memoryType,'shared system memory');
  assert.equal(decision.capacityBytes,8*gib);
  assert.equal(decision.usableBytes,Math.floor(8*gib*0.65));
});

test('Auto never assumes memory size when a compatible GPU reports no budget',()=>{
  const decision=chooseGpuOffload({
    choice:'auto',
    modelBytes:2*gib,
    contextTokens:4096,
    gpuDevices:[gpu({dedicatedMemoryBytes:null,sharedMemoryBytes:null})],
    availableMemoryBytes:16*gib
  });
  assert.equal(decision.mode,'cpu');
  assert.equal(decision.gpuLayers,0);
  assert.match(decision.message,/reported memory budget/);
});

test('GPU option requires an enumerated compatible device and a known model size',()=>{
  const unavailable=chooseGpuOffload({choice:'gpu',modelBytes:2*gib,gpuDevices:[]});
  const unknown=chooseGpuOffload({choice:'gpu',modelBytes:null,gpuDevices:[gpu()]});
  assert.equal(unavailable.mode,'unavailable');
  assert.equal(unknown.mode,'unavailable');
  assert.match(unknown.error,/model size is unknown/);
});

test('CPU-only mode always disables GPU offload even when GPU memory is available',()=>{
  const decision=chooseGpuOffload({choice:'cpu',modelBytes:2*gib,gpuDevices:[gpu()]});
  assert.equal(decision.mode,'cpu');
  assert.equal(decision.gpuLayers,0);
  assert.match(decision.message,/CPU-only inference is selected/);
});


test('dedicated VRAM remains the safety ceiling even when shared memory is larger',()=>{
  const decision=chooseGpuOffload({
    choice:'auto',
    modelBytes:2*gib,
    contextTokens:4096,
    gpuDevices:[gpu({dedicatedMemoryBytes:512*1024*1024,sharedMemoryBytes:12*gib})],
    availableMemoryBytes:16*gib
  });
  assert.equal(decision.mode,'cpu');
  assert.equal(decision.usableBytes,Math.floor(512*1024*1024*0.8));
  assert.match(decision.message,/dedicated VRAM/);
});


test('Auto fallback recognizes GPU runtime startup failures but not ordinary model errors',()=>{
  assert.equal(isGpuRuntimeStartupError('llama.cpp Vulkan runtime did not become ready'),true);
  assert.equal(isGpuRuntimeStartupError('Vulkan was requested, but no supported GPU was enumerated'),true);
  assert.equal(isGpuRuntimeStartupError('Metal runtime failed to allocate GPU memory'),true);
  assert.equal(isGpuRuntimeStartupError('Model not found in Titan library'),false);
  assert.equal(isGpuRuntimeStartupError('A model is already connected'),false);
});
