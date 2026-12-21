import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHuggingFaceModel,
  normalizeGgufFiles,
  estimateModelMemory,
  classifyModelFit,
  parseQuantization,
  formatModelParameters,
} from '../native-app/frontend/src/model-library.js';

test('Hugging Face model cards normalize real repository metadata without inventing values', () => {
  const model = normalizeHuggingFaceModel({
    id: 'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',
    downloads: 125000,
    likes: 342,
    lastModified: '2026-12-01T12:00:00Z',
    pipeline_tag: 'text-generation',
    gated: false,
    tags: ['gguf', 'text-generation', 'license:apache-2.0', '7b'],
  });

  assert.equal(model.id, 'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF');
  assert.equal(model.author, 'Qwen');
  assert.equal(model.downloads, 125000);
  assert.equal(model.likes, 342);
  assert.equal(model.gated, false);
  assert.equal(model.isGguf, true);
  assert.equal(model.license, 'apache-2.0');
  assert.equal(model.parameters, '7B');
});

test('unknown and malformed Hugging Face metadata remains unknown instead of becoming fake zeros', () => {
  const model = normalizeHuggingFaceModel({ id: 'publisher/model' });
  assert.equal(model.downloads, null);
  assert.equal(model.likes, null);
  assert.equal(model.license, null);
  assert.equal(model.lastModified, null);
  assert.equal(model.gated, null);
  assert.equal(model.isGguf, false);
});

test('GGUF file filtering retains only downloadable GGUF files and their real sizes', () => {
  const files = normalizeGgufFiles([
    { type: 'file', path: 'README.md', size: 120 },
    { type: 'file', path: 'Q4_K_M/model.gguf', size: 4200000000, lfs: { size: 4200000000 } },
    { type: 'directory', path: 'Q4_K_M' },
    { type: 'file', path: 'model-Q5_K_M.GGUF', size: 5100000000 },
    { type: 'file', path: '../escape.gguf', size: 4 },
  ]);
  assert.deepEqual(files.map(file => file.path), ['Q4_K_M/model.gguf', 'model-Q5_K_M.GGUF']);
  assert.equal(files[0].sizeBytes, 4200000000);
  assert.equal(files[1].sizeBytes, 5100000000);
  assert.equal(files[0].quantization, 'Q4_K_M');
});

test('GGUF model file metadata preserves only valid Hugging Face LFS SHA-256 checksums', () => {
  const files = normalizeGgufFiles([
    { type: 'file', path: 'model-Q4_K_M.gguf', size: 1000, lfs: { size: 1000, sha256: 'A'.repeat(64) } },
    { type: 'file', path: 'model-Q5_K_M.gguf', size: 2000, lfs: { size: 2000, oid: 'sha256:' + 'b'.repeat(64) } },
    { type: 'file', path: 'model-Q6_K.gguf', size: 3000, lfs: { size: 3000, sha256: 'not-a-checksum' } },
  ]);
  assert.equal(files[0].sha256, 'a'.repeat(64));
  assert.equal(files[1].sha256, 'b'.repeat(64));
  assert.equal(files[2].sha256, null);
});


test('GGUF download metadata includes a real expected byte count for disk-space checks', () => {
  const files = normalizeGgufFiles([
    { type: 'file', path: 'Q4_K_M/model.gguf', size: 4_200_000_000, lfs: { size: 4_200_000_000 } },
  ]);
  assert.equal(files[0].sizeBytes, 4_200_000_000);
});

test('memory estimates are explicit approximations and scale with model size and context', () => {
  const base = estimateModelMemory(4_000_000_000, 4096);
  const largerContext = estimateModelMemory(4_000_000_000, 8192);
  const largerModel = estimateModelMemory(8_000_000_000, 4096);

  assert.ok(base.totalBytes > 4_000_000_000);
  assert.ok(largerContext.totalBytes > base.totalBytes);
  assert.ok(largerModel.totalBytes > base.totalBytes);
  assert.equal(base.isEstimate, true);
});

test('compatibility classification never guarantees a model will run', () => {
  assert.equal(classifyModelFit(5_000_000_000, 16_000_000_000), 'likely-fit');
  assert.equal(classifyModelFit(14_000_000_000, 8_000_000_000), 'likely-too-large');
  assert.equal(classifyModelFit(null, 16_000_000_000), 'unknown');
  assert.equal(classifyModelFit(5_000_000_000, null), 'unknown');
});

test('quantization and parameter labels are parsed from filenames and tags conservatively', () => {
  assert.equal(parseQuantization('Qwen-7B-Q4_K_M.gguf'), 'Q4_K_M');
  assert.equal(parseQuantization('model-f16.gguf'), 'F16');
  assert.equal(parseQuantization('model.gguf'), null);
  assert.equal(formatModelParameters(['gguf', '8b']), '8B');
  assert.equal(formatModelParameters(['gguf', 'text-generation']), null);
});
