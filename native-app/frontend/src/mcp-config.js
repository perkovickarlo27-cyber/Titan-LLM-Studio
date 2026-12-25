const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;
const MAX_SERVERS = 32;
const MAX_ARGS = 128;
const MAX_ENV_VARS = 128;
const MAX_TOOLS_PER_SERVER = 256;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertText(value, field, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength || value.includes('\0')) {
    throw new TypeError(`${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
  return value.trim();
}

function validateServerName(value) {
  const name = assertText(value, 'MCP server name', 64);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)) {
    throw new TypeError(`Invalid MCP server name "${name}". Use letters, numbers, dots, underscores or hyphens.`);
  }
  return name;
}

function normalizeServer(value, name) {
  if (!isRecord(value)) throw new TypeError(`MCP server "${name}" must be an object.`);
  if (Object.hasOwn(value, 'shell')) {
    throw new TypeError(`MCP server "${name}" cannot set shell. Titan starts the configured executable without a shell.`);
  }
  const command = assertText(value.command, `mcpServers.${name}.command`, 1024);
  const hasWhitespace = [...command].some(character => character.trim() === '');
  const isExplicitPath = command.includes('/') || command.includes(String.fromCharCode(92));
  if (hasWhitespace && !isExplicitPath) {
    throw new TypeError(`mcpServers.${name}.command must be only the executable. Put arguments in the args array; shell command strings are not supported.`);
  }
  if (value.args !== undefined && (!Array.isArray(value.args) || value.args.length > MAX_ARGS)) {
    throw new TypeError(`mcpServers.${name}.args must be an array of at most ${MAX_ARGS} strings.`);
  }
  const args = (value.args || []).map((arg, index) => {
    if (typeof arg !== 'string' || arg.length > 2048 || arg.includes('\0')) {
      throw new TypeError(`mcpServers.${name}.args[${index}] must be a string without NUL characters.`);
    }
    return arg;
  });
  if (value.env !== undefined && !isRecord(value.env)) {
    throw new TypeError(`mcpServers.${name}.env must be an object of environment variables.`);
  }
  const env = {};
  const envEntries = Object.entries(value.env || {});
  if (envEntries.length > MAX_ENV_VARS) throw new TypeError(`mcpServers.${name}.env exceeds ${MAX_ENV_VARS} variables.`);
  for (const [key, content] of envEntries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key) || typeof content !== 'string' || content.length > 8192 || content.includes('\0')) {
      throw new TypeError(`Invalid environment variable in MCP server "${name}": ${key}`);
    }
    env[key] = content;
  }
  const cwd = value.cwd === undefined || value.cwd === '' ? undefined : assertText(value.cwd, `mcpServers.${name}.cwd`, 4096);
  const timeoutMs = value.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : Number(value.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError(`mcpServers.${name}.timeoutMs must be between 1000 and ${MAX_TIMEOUT_MS} milliseconds.`);
  }
  if (value.disabled !== undefined && typeof value.disabled !== 'boolean') {
    throw new TypeError(`mcpServers.${name}.disabled must be true or false.`);
  }
  return {
    command,
    args,
    ...(Object.keys(env).length ? { env } : {}),
    ...(cwd ? { cwd } : {}),
    timeoutMs,
    disabled: value.disabled === true
  };
}

export function parseMcpConfig(input = '{}') {
  let parsed;
  try {
    parsed = typeof input === 'string' ? JSON.parse(input || '{}') : input;
  } catch (error) {
    throw new TypeError(`Invalid MCP JSON: ${error.message}`);
  }
  if (!isRecord(parsed)) throw new TypeError('MCP configuration must be a JSON object.');
  const unexpectedRootKeys = Object.keys(parsed).filter(key => key !== 'mcpServers');
  if (unexpectedRootKeys.length) throw new TypeError(`Unsupported MCP root properties: ${unexpectedRootKeys.join(', ')}. Expected a standard mcpServers object.`);
  if (parsed.mcpServers === undefined) return { mcpServers: {} };
  if (!isRecord(parsed.mcpServers)) throw new TypeError('MCP configuration requires an object named mcpServers.');
  const entries = Object.entries(parsed.mcpServers);
  if (entries.length > MAX_SERVERS) throw new TypeError(`MCP supports up to ${MAX_SERVERS} configured servers.`);
  const mcpServers = {};
  for (const [rawName, config] of entries) {
    const name = validateServerName(rawName);
    mcpServers[name] = normalizeServer(config, name);
  }
  return { mcpServers };
}

function slug(value, limit) {
  const safe = String(value).normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  return (safe || 'tool').slice(0, limit);
}

function stableHash(value) {
  let hash = 0x811c9dc5;
  for (const character of String(value)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function mcpToolDefinitionName(serverName, toolName) {
  const server = String(serverName);
  const tool = String(toolName);
  return `mcp__${slug(server, 12)}__${slug(tool, 20)}__${stableHash(server + '\0' + tool)}`;
}

function normalizeToolSchema(schema) {
  if (!isRecord(schema)) return { type: 'object', properties: {}, additionalProperties: true };
  try {
    const copy = JSON.parse(JSON.stringify(schema));
    if (!isRecord(copy) || (copy.type !== undefined && copy.type !== 'object')) {
      return { type: 'object', properties: {}, additionalProperties: true };
    }
    if (!isRecord(copy.properties)) copy.properties = {};
    copy.type = 'object';
    return copy;
  } catch {
    return { type: 'object', properties: {}, additionalProperties: true };
  }
}

export function buildMcpToolRegistry(serverStatuses = []) {
  const definitions = [];
  const lookup = {};
  const servers = Array.isArray(serverStatuses) ? serverStatuses : [];
  const lexical = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  for (const server of [...servers].filter(item => item?.connected && typeof item.name === 'string').sort((a, b) => lexical(a.name,b.name))) {
    const tools = Array.isArray(server.tools) ? server.tools : [];
    for (const tool of [...tools].filter(item => typeof item?.name === 'string' && item.name.trim()).slice(0, MAX_TOOLS_PER_SERVER).sort((a, b) => lexical(a.name,b.name))) {
      const name = mcpToolDefinitionName(server.name, tool.name);
      if (Object.hasOwn(lookup, name)) continue;
      lookup[name] = { serverName: server.name, toolName: tool.name };
      const description = typeof tool.description === 'string' ? tool.description.trim().slice(0, 1200) : 'MCP tool provided by the connected server.';
      definitions.push({
        type: 'function',
        function: {
          name,
          description: `MCP server "${server.name}": ${description}`.slice(0, 1800),
          parameters: normalizeToolSchema(tool.inputSchema)
        }
      });
    }
  }
  return { definitions, lookup };
}
