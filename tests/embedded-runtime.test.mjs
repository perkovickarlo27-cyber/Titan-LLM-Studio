import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmbeddedRuntime, normalizeChatMessages } from '../native-app/frontend/src/embedded-runtime.js';

class TestChannel {
  onmessage = null;
  send(value) { this.onmessage?.(value); }
}

test('tool calls and results stay in the conversation history across agent iterations', () => {
  const normalized = normalizeChatMessages([
    { role: 'user', content: 'Inspect README.' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{
        id: 'call-42',
        type: 'function',
        function: { name: 'project_read_file', arguments: '{"path":"README.md"}' },
      }],
    },
    { role: 'tool', tool_call_id: 'call-42', content: 'README contents' },
  ]);

  assert.deepEqual(normalized, [
    { role: 'user', content: 'Inspect README.' },
    { role: 'assistant', content: '[Tool call call-42] project_read_file\nArguments: {"path":"README.md"}' },
    { role: 'tool', content: '[Tool result for call-42]\n\nREADME contents' },
  ]);
});

test('embedded runtime loads the selected GGUF directly through Tauri plugin IPC', async () => {
  const calls = [];
  const runtime = createEmbeddedRuntime({
    Channel: TestChannel,
    invoke: async (command, args) => {
      calls.push({ command, args });
      return { id: 'titan-local', object: 'model' };
    },
  });

  const result = await runtime.load({
    model: 'titan-local',
    path: 'C:\\Titan\\models\\qwen.gguf',
    nCtx: 8192,
    nThreads: 6,
    nGpuLayers: 0,
  });

  assert.equal(calls[0].command, 'plugin:llama-crab|load_model');
  assert.equal(calls[0].args.payload.path, 'C:\\Titan\\models\\qwen.gguf');
  assert.equal(calls[0].args.payload.nCtx, 8192);
  assert.equal(calls[0].args.payload.nThreads, 6);
  assert.equal(calls[0].args.payload.nThreadsBatch, 6);
  assert.equal(calls[0].args.payload.nGpuLayers, 0);
  assert.equal(runtime.activeModel, 'titan-local');
  assert.match(result.backend, /embedded engine/);
});

test('streamed text and fragmented function calls are reassembled into the agent response', async () => {
  const calls = [];
  const runtime = createEmbeddedRuntime({
    Channel: TestChannel,
    invoke: async (command, args) => {
      calls.push({ command, args });
      if (command.endsWith('|load_model')) return { id: 'titan-local' };
      if (command.endsWith('|stream_chat_completion')) {
        const channel = args.onChunk;
        channel.send({
          requestId: 'request-1',
          choices: [{ delta: { content: 'Looking ', tool_calls: [{
            index: 0, id: 'call-1', type: 'function',
            function: { name: 'project_', arguments: '{"path":' },
          }] } }],
        });
        channel.send({
          choices: [{ delta: { content: 'inside the project.', tool_calls: [{
            index: 0, function: { name: 'read_file', arguments: '"README.md"}' },
          }] } }],
          usage: { prompt_tokens: 20, completion_tokens: 9, total_tokens: 29 },
        });
      }
      return undefined;
    },
  });

  await runtime.load({ model: 'titan-local', path: '/models/test.gguf', nCtx: 4096, nThreads: 4 });
  const deltas = [];
  const result = await runtime.chat({
    messages: [{ role: 'user', content: 'Inspect the project.' }],
    tools: [{ type: 'function', function: { name: 'project_read_file' } }],
    maxTokens: 512,
    onContent: text => deltas.push(text),
  });

  assert.equal(deltas.join(''), 'Looking inside the project.');
  assert.equal(result.choices[0].message.content, 'Looking inside the project.');
  assert.equal(result.choices[0].message.tool_calls[0].id, 'call-1');
  assert.equal(result.choices[0].message.tool_calls[0].function.name, 'project_read_file');
  assert.equal(result.choices[0].message.tool_calls[0].function.arguments, '{"path":"README.md"}');
  assert.equal(result.usage.total_tokens, 29);
  assert.ok(calls.some(call => call.command.endsWith('|stream_chat_completion') && call.args.payload.max_tokens === 512));
  assert.ok(calls.some(call => call.command.endsWith('|stream_chat_completion') && call.args.payload.tool_choice === 'auto'));
});

test('aborting a generation sends the plugin cancellation request ID', async () => {
  let finishStream;
  let streamStarted;
  const started = new Promise(resolve => { streamStarted = resolve; });
  const commands = [];
  const runtime = createEmbeddedRuntime({
    Channel: TestChannel,
    invoke: (command, args) => {
      commands.push(command);
      if (command.endsWith('|load_model')) return Promise.resolve({ id: 'titan-local' });
      if (command.endsWith('|stream_chat_completion')) {
        args.onChunk.send({ requestId: 'cancel-me', choices: [{ delta: { content: 'one' } }] });
        streamStarted();
        return new Promise(resolve => { finishStream = resolve; });
      }
      return Promise.resolve();
    },
  });

  await runtime.load({ model: 'titan-local', path: '/models/test.gguf', nCtx: 4096, nThreads: 4 });
  const controller = new AbortController();
  const pending = runtime.chat({
    messages: [{ role: 'user', content: 'Stop this.' }],
    signal: controller.signal,
  });
  await started;
  controller.abort();
  await Promise.resolve();
  finishStream();
  await assert.rejects(pending, /Generation stopped by the user/);
  assert.ok(commands.includes('plugin:llama-crab|cancel'));
});

test('unloading releases the active in-process model', async () => {
  const calls = [];
  const runtime = createEmbeddedRuntime({
    Channel: TestChannel,
    invoke: async command => { calls.push(command); },
  });
  await runtime.load({ model: 'titan-local', path: '/models/test.gguf', nCtx: 4096, nThreads: 4 });
  await runtime.unload();
  assert.equal(runtime.activeModel, '');
  assert.deepEqual(calls, ['plugin:llama-crab|load_model', 'plugin:llama-crab|unload_model']);
});
