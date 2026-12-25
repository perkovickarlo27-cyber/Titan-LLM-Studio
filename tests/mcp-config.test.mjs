import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMcpConfig,
  buildMcpToolRegistry,
  mcpToolDefinitionName
} from '../native-app/frontend/src/mcp-config.js';

test('MCP config accepts the standard mcpServers JSON shape and normalizes safe defaults', () => {
  const parsed = parseMcpConfig(JSON.stringify({
    mcpServers: {
      github: { command: 'node', args: ['server.js'], env: { GITHUB_TOKEN: 'local-secret' } },
      'filesystem-local': { command: 'python', args: ['-m', 'server'], disabled: true }
    }
  }));
  assert.deepEqual(Object.keys(parsed.mcpServers), ['github', 'filesystem-local']);
  assert.equal(parsed.mcpServers.github.timeoutMs, 15000);
  assert.equal(parsed.mcpServers.github.cwd, undefined);
  assert.deepEqual(parsed.mcpServers.github.args, ['server.js']);
  assert.equal(parsed.mcpServers['filesystem-local'].disabled, true);
});

test('MCP config rejects shell strings, malformed commands and invalid environment keys', () => {
  for (const config of [
    { mcpServers: { bad: { command: 'node server.js' } } },
    { mcpServers: { bad: { command: '', args: [] } } },
    { mcpServers: { bad: { command: 'node', shell: true } } },
    { mcpServers: { bad: { command: 'node', env: { 'BAD KEY': 'x' } } } },
    { mcpServers: { bad: { command: 'node', args: ['node\u0000'] } } },
    { mcpServers: { bad: { command: 'node', timeoutMs: 999999 } } },
    { mcpServers: { bad: { command: 'node', args: 'server.js' } } },
    { mcpServers: [] }
  ]) assert.throws(() => parseMcpConfig(config));
});

test('MCP config fails closed on malformed JSON and unknown root shapes', () => {
  assert.throws(() => parseMcpConfig('{broken'));
  assert.throws(() => parseMcpConfig({ servers: { github: { command: 'node' } } }));
  assert.deepEqual(parseMcpConfig('{}'), { mcpServers: {} });
});

test('MCP tool registry produces stable collision-resistant function names and exact dispatch mapping', () => {
  const servers = [
    { name: 'github-prod', connected: true, tools: [
      { name: 'create issue', description: 'Create an issue', inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } },
      { name: 'search', description: 'Search repository', inputSchema: { type: 'object', properties: {} } }
    ] },
    { name: 'github_prod', connected: true, tools: [
      { name: 'create issue', description: 'Create another issue', inputSchema: { type: 'object', properties: {} } }
    ] },
    { name: 'offline', connected: false, tools: [{ name: 'hidden', inputSchema: { type: 'object' } }] }
  ];
  const first = buildMcpToolRegistry(servers);
  const second = buildMcpToolRegistry(servers);
  assert.equal(first.definitions.length, 3);
  assert.deepEqual(first.definitions.map(x => x.function.name), second.definitions.map(x => x.function.name));
  assert.equal(new Set(first.definitions.map(x => x.function.name)).size, 3);
  const name = mcpToolDefinitionName('github-prod', 'create issue');
  assert.equal(first.lookup[name].serverName, 'github-prod');
  assert.equal(first.lookup[name].toolName, 'create issue');
  assert.equal(first.definitions[0].type, 'function');
  assert.equal(first.definitions[0].function.parameters.type, 'object');
  assert.ok(first.definitions[0].function.description.includes('github-prod'));
});
