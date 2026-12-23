import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBenchmarkSample, summarizeBenchmarkSamples } from '../native-app/frontend/src/benchmark.js';

test('benchmark separates prompt processing, first-token and generation intervals',()=>{
  const sample=calculateBenchmarkSample({totalLatencyMs:500,ttftMs:100,promptTokens:50,completionTokens:80});
  assert.equal(sample.promptTokensPerSecond,500);
  assert.equal(sample.generationTokensPerSecond,200);
  assert.equal(sample.totalLatencyMs,500);
});

test('benchmark does not invent throughput when the runtime omits timing or usage data',()=>{
  const sample=calculateBenchmarkSample({totalLatencyMs:600,ttftMs:null,promptTokens:40,completionTokens:70});
  assert.equal(sample.promptTokensPerSecond,null);
  assert.equal(sample.generationTokensPerSecond,null);
});

test('benchmark summary reports median throughput and nearest-rank p95 latency',()=>{
  const samples=[
    calculateBenchmarkSample({totalLatencyMs:500,ttftMs:100,promptTokens:50,completionTokens:80}),
    calculateBenchmarkSample({totalLatencyMs:700,ttftMs:200,promptTokens:100,completionTokens:100}),
    calculateBenchmarkSample({totalLatencyMs:900,ttftMs:300,promptTokens:150,completionTokens:120})
  ];
  const summary=summarizeBenchmarkSamples(samples);
  assert.equal(summary.sampleCount,3);
  assert.equal(summary.medianTtftMs,200);
  assert.equal(summary.medianPromptTokensPerSecond,500);
  assert.equal(summary.medianGenerationTokensPerSecond,200);
  assert.equal(summary.medianTotalLatencyMs,700);
  assert.equal(summary.p95TotalLatencyMs,900);
});

test('benchmark percentile and medians ignore missing numeric measurements',()=>{
  const summary=summarizeBenchmarkSamples([
    calculateBenchmarkSample({totalLatencyMs:400,ttftMs:null,promptTokens:null,completionTokens:null}),
    calculateBenchmarkSample({totalLatencyMs:800,ttftMs:100,promptTokens:40,completionTokens:70})
  ]);
  assert.equal(summary.medianTtftMs,100);
  assert.equal(summary.medianTotalLatencyMs,600);
  assert.equal(summary.p95TotalLatencyMs,800);
  assert.equal(summary.medianGenerationTokensPerSecond,100);
});
