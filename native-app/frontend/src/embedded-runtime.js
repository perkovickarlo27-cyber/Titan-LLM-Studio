const PLUGIN = 'plugin:llama-crab';

function abortError() {
  return new Error('Generation stopped by the user.');
}

function mergeToolCall(calls, fragment) {
  const index = Number.isInteger(fragment?.index) ? fragment.index : 0;
  if (index < 0 || index >= 32) throw new Error('Local model returned too many parallel tool calls.');
  const current = calls.get(index) || {
    id: '',
    type: 'function',
    function: { name: '', arguments: '' },
  };
  if (typeof fragment?.id === 'string') current.id = fragment.id;
  if (typeof fragment?.type === 'string') current.type = fragment.type;
  if (typeof fragment?.function?.name === 'string') current.function.name += fragment.function.name;
  if (typeof fragment?.function?.arguments === 'string') current.function.arguments += fragment.function.arguments;
  calls.set(index, current);
}

export function createEmbeddedRuntime({ invoke, Channel }) {
  if (typeof invoke !== 'function' || typeof Channel !== 'function') {
    throw new TypeError('The embedded runtime requires Tauri invoke and Channel.');
  }

  let activeModel = '';

  return {
    get activeModel() {
      return activeModel;
    },

    async load({ model, path, nCtx, nThreads, nGpuLayers = 0, nBatch, nUbatch, flashAttn, offloadKqv }) {
      if (typeof model !== 'string' || !model.trim()) throw new Error('A model identifier is required.');
      if (typeof path !== 'string' || !path.trim()) throw new Error('A resolved local GGUF path is required.');
      if (!path.toLowerCase().endsWith('.gguf')) throw new Error('Titan only loads GGUF model files.');
      if (activeModel) await this.unload();

      const startedAt = performance.now();
      const loaded = await invoke(`${PLUGIN}|load_model`, {
        payload: {
          id: model,
          path,
          kind: 'chat',
          nCtx,
          nThreads,
          nThreadsBatch: nThreads,
          nGpuLayers,
          nBatch,
          nUbatch,
          flashAttn,
          offloadKqv,
        },
      });
      activeModel = model;
      return {
        modelName: path.split(/[\\/]/).pop(),
        backend: 'Titan embedded engine · llama.cpp',
        startupMs: Math.round(performance.now() - startedAt),
        model: loaded,
      };
    },

    async unload() {
      if (!activeModel) return;
      const model = activeModel;
      await invoke(`${PLUGIN}|unload_model`, { id: model });
      activeModel = '';
    },

    async chat({ messages, tools = [], maxTokens = 2048, signal, onContent, onFirstToken }) {
      if (!activeModel) throw new Error('Load a local GGUF model first.');
      if (signal?.aborted) throw abortError();

      const channel = new Channel();
      const toolCalls = new Map();
      let content = '';
      let usage = null;
      let requestId = '';
      let abortRequested = false;
      let cancelSent = false;

      const sendCancel = () => {
        if (!requestId || cancelSent) return;
        cancelSent = true;
        void invoke(`${PLUGIN}|cancel`, { requestId }).catch(() => {});
      };
      const abort = () => {
        abortRequested = true;
        sendCancel();
      };

      channel.onmessage = (chunk) => {
        if (typeof chunk?.requestId === 'string' && chunk.requestId) requestId = chunk.requestId;
        if (abortRequested) sendCancel();
        if (chunk?.usage) usage = chunk.usage;

        for (const choice of chunk?.choices || []) {
          const delta = choice?.delta || {};
          if (typeof delta.content === 'string' && delta.content) {
            const first = content.length === 0;
            content += delta.content;
            if (first) onFirstToken?.();
            onContent?.(delta.content);
          }
          for (const fragment of delta.tool_calls || []) mergeToolCall(toolCalls, fragment);
        }
      };

      signal?.addEventListener('abort', abort, { once: true });
      try {
        await invoke(`${PLUGIN}|stream_chat_completion`, {
          payload: {
            model: activeModel,
            messages,
            stream: true,
            maxTokens: Math.max(128, Math.min(8192, Number(maxTokens) || 2048)),
            temperature: 0.25,
            tools,
            toolChoice: tools.length ? 'auto' : undefined,
          },
          onChunk: channel,
        });
        if (abortRequested || signal?.aborted) throw abortError();

        const message = { role: 'assistant', content: content || null };
        if (toolCalls.size) {
          message.tool_calls = [...toolCalls.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, call]) => call);
        }
        return {
          choices: [{ message }],
          ...(usage ? { usage } : {}),
        };
      } catch (error) {
        if (abortRequested || signal?.aborted) throw abortError();
        throw error;
      } finally {
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}
