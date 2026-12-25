use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{mpsc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State};

const CURRENT_PROTOCOL: &str = "2026-07-28";
const LEGACY_PROTOCOL: &str = "2025-11-25";
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MAX_TIMEOUT_MS: u64 = 60_000;
const MAX_SERVERS: usize = 32;
const MAX_TOOLS: usize = 256;
const MAX_TOOL_SCHEMA_BYTES: usize = 64 * 1024;

#[derive(Default)]
pub struct McpState {
    connections: Mutex<HashMap<String, McpConnection>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct McpServerConfig {
    command: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    disabled: bool,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct McpConfig {
    #[serde(default)]
    mcp_servers: HashMap<String, McpServerConfig>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct McpToolInfo {
    name: String,
    description: String,
    input_schema: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    name: String,
    command: String,
    args: Vec<String>,
    disabled: bool,
    connected: bool,
    tool_count: usize,
    tools: Vec<McpToolInfo>,
    server_name: Option<String>,
    server_version: Option<String>,
    protocol_version: Option<String>,
}

struct McpConnection {
    child: Child,
    stdin: ChildStdin,
    incoming: mpsc::Receiver<Value>,
    next_id: u64,
    timeout: Duration,
    modern: bool,
    tools: Vec<McpToolInfo>,
    server_name: Option<String>,
    server_version: Option<String>,
    protocol_version: Option<String>,
}

impl Drop for McpConnection {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl McpConnection {
    fn spawn(config: &McpServerConfig) -> Result<Self, String> {
        validate_server_config(config)?;
        let mut command = command_for_server(config)?;
        command
            .args(&config.args)
            .envs(&config.env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        if let Some(cwd) = config.cwd.as_deref() {
            let path = PathBuf::from(cwd);
            if !path.is_dir() {
                return Err(format!("MCP working directory does not exist: {cwd}"));
            }
            command.current_dir(path);
        }

        let mut child = command.spawn().map_err(|error| {
            format!("Could not start MCP server process '{}': {error}", config.command)
        })?;
        let stdin = child.stdin.take().ok_or_else(|| "MCP server stdin was not available.".to_string())?;
        let stdout = child.stdout.take().ok_or_else(|| "MCP server stdout was not available.".to_string())?;
        let (sender, incoming) = mpsc::channel::<Value>();

        thread::Builder::new()
            .name("titan-mcp-stdio".into())
            .spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    let Ok(line) = line else { break };
                    if line.trim().is_empty() { continue; }
                    if let Ok(message) = serde_json::from_str::<Value>(&line) {
                        if sender.send(message).is_err() { break; }
                    }
                }
            })
            .map_err(|error| format!("Could not start MCP response reader: {error}"))?;

        Ok(Self {
            child,
            stdin,
            incoming,
            next_id: 1,
            timeout: Duration::from_millis(config.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).clamp(1000, MAX_TIMEOUT_MS)),
            modern: false,
            tools: Vec::new(),
            server_name: None,
            server_version: None,
            protocol_version: None,
        })
    }

    fn send_request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        let request = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params});
        self.write_message(&request)?;

        let deadline = Instant::now() + self.timeout;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(format!("MCP request '{method}' timed out after {} ms.", self.timeout.as_millis()));
            }
            let message = self.incoming.recv_timeout(remaining).map_err(|error| match error {
                mpsc::RecvTimeoutError::Timeout => format!("MCP request '{method}' timed out after {} ms.", self.timeout.as_millis()),
                mpsc::RecvTimeoutError::Disconnected => "MCP server closed its stdout stream.".to_string(),
            })?;
            if message.get("id") != Some(&json!(id)) { continue; }
            if let Some(error) = message.get("error") {
                let code = error.get("code").and_then(Value::as_i64).unwrap_or(-32000);
                let text = error.get("message").and_then(Value::as_str).unwrap_or("Unknown JSON-RPC error");
                return Err(format!("MCP server error {code}: {text}"));
            }
            return message.get("result").cloned().ok_or_else(|| format!("MCP response for '{method}' did not include a result."));
        }
    }

    fn send_notification(&mut self, method: &str, params: Value) -> Result<(), String> {
        self.write_message(&json!({"jsonrpc":"2.0","method":method,"params":params}))
    }

    fn write_message(&mut self, message: &Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(message).map_err(|error| error.to_string())?;
        bytes.push(b'\n');
        self.stdin.write_all(&bytes).map_err(|error| format!("Could not write to MCP server stdin: {error}"))?;
        self.stdin.flush().map_err(|error| format!("Could not flush MCP server stdin: {error}"))
    }

    fn connect_and_discover(mut self) -> Result<Self, String> {
        let discovery_meta = request_meta();
        match self.send_request("server/discover", json!({"_meta":discovery_meta})) {
            Ok(result) => {
                let versions = result.get("supportedVersions").and_then(Value::as_array).cloned().unwrap_or_default();
                if versions.iter().any(|value| value.as_str() == Some(CURRENT_PROTOCOL)) {
                    self.modern = true;
                    self.protocol_version = Some(CURRENT_PROTOCOL.to_string());
                    let info = result.get("_meta")
                        .and_then(|meta| meta.get("io.modelcontextprotocol/serverInfo"))
                        .or_else(|| result.get("serverInfo"));
                    self.server_name = info.and_then(|value| value.get("name")).and_then(Value::as_str).map(str::to_string);
                    self.server_version = info.and_then(|value| value.get("version")).and_then(Value::as_str).map(str::to_string);
                } else {
                    self.initialize_legacy()?;
                }
            }
            Err(_) => self.initialize_legacy()?,
        }
        self.refresh_tools()?;
        Ok(self)
    }

    fn initialize_legacy(&mut self) -> Result<(), String> {
        let result = self.send_request("initialize", json!({
            "protocolVersion": LEGACY_PROTOCOL,
            "capabilities": {},
            "clientInfo": {"name":"Titan LLM Studio","version":env!("CARGO_PKG_VERSION")}
        }))?;
        let negotiated = result.get("protocolVersion").and_then(Value::as_str).unwrap_or(LEGACY_PROTOCOL);
        self.protocol_version = Some(negotiated.to_string());
        self.server_name = result.get("serverInfo").and_then(|value| value.get("name")).and_then(Value::as_str).map(str::to_string);
        self.server_version = result.get("serverInfo").and_then(|value| value.get("version")).and_then(Value::as_str).map(str::to_string);
        self.modern = false;
        self.send_notification("notifications/initialized", json!({}))?;
        Ok(())
    }

    fn refresh_tools(&mut self) -> Result<(), String> {
        let mut cursor: Option<String> = None;
        let mut tools = Vec::new();
        for _ in 0..32 {
            let mut params = json!({});
            if self.modern {
                params["_meta"] = request_meta();
            }
            if let Some(cursor) = cursor.take() {
                params["cursor"] = json!(cursor);
            }
            let result = self.send_request("tools/list", params)?;
            if let Some(values) = result.get("tools").and_then(Value::as_array) {
                for value in values {
                    let name = value.get("name").and_then(Value::as_str).unwrap_or("").trim();
                    if name.is_empty() { continue; }
                    let schema = value.get("inputSchema").cloned().unwrap_or_else(|| json!({"type":"object","properties":{}}));
                    if serde_json::to_vec(&schema).map(|bytes| bytes.len() > MAX_TOOL_SCHEMA_BYTES).unwrap_or(true) { continue; }
                    tools.push(McpToolInfo {
                        name: name.to_string(),
                        description: value.get("description").and_then(Value::as_str).unwrap_or("MCP tool").to_string(),
                        input_schema: schema,
                    });
                    if tools.len() >= MAX_TOOLS { break; }
                }
            }
            if tools.len() >= MAX_TOOLS { break; }
            cursor = result.get("nextCursor").and_then(Value::as_str).map(str::to_string);
            if cursor.is_none() { break; }
        }
        self.tools = tools;
        Ok(())
    }

    fn call_tool(&mut self, name: &str, arguments: Value) -> Result<Value, String> {
        if !arguments.is_object() {
            return Err("MCP tool arguments must be a JSON object.".into());
        }
        if !self.tools.iter().any(|tool| tool.name == name) {
            return Err(format!("MCP tool '{name}' is not exposed by this connected server."));
        }
        let mut params = json!({"name":name,"arguments":arguments});
        if self.modern {
            params["_meta"] = request_meta();
        }
        let result = self.send_request("tools/call", params)?;
        if result.get("isError").and_then(Value::as_bool) == Some(true) {
            let detail = result.get("content").and_then(Value::as_array)
                .map(|items| items.iter().filter_map(|item| item.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"))
                .unwrap_or_else(|| "The MCP server reported a tool error.".into());
            return Err(detail);
        }
        Ok(result)
    }

    fn status(&self, name: &str, config: &McpServerConfig) -> McpServerStatus {
        McpServerStatus {
            name: name.to_string(),
            command: config.command.clone(),
            args: config.args.clone(),
            disabled: config.disabled,
            connected: true,
            tool_count: self.tools.len(),
            tools: self.tools.clone(),
            server_name: self.server_name.clone(),
            server_version: self.server_version.clone(),
            protocol_version: self.protocol_version.clone(),
        }
    }
}

fn request_meta() -> Value {
    json!({
        "io.modelcontextprotocol/protocolVersion": CURRENT_PROTOCOL,
        "io.modelcontextprotocol/clientInfo": {"name":"Titan LLM Studio","version":env!("CARGO_PKG_VERSION")},
        "io.modelcontextprotocol/clientCapabilities": {}
    })
}

fn validate_server_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 64 || !name.as_bytes()[0].is_ascii_alphanumeric()
        || !name.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte)) {
        return Err(format!("Invalid MCP server name '{name}'. Use letters, numbers, dot, underscore and hyphen."));
    }
    Ok(())
}

fn validate_server_config(config: &McpServerConfig) -> Result<(), String> {
    if config.command.trim().is_empty() || config.command.len() > 1024 || config.command.contains('\0') {
        return Err("MCP command must be a valid executable path or command name.".into());
    }
    if config.args.len() > 128 || config.args.iter().any(|arg| arg.len() > 2048 || arg.contains('\0')) {
        return Err("MCP args must contain at most 128 strings, each no longer than 2048 characters.".into());
    }
    if config.env.len() > 128 {
        return Err("MCP environment contains too many variables.".into());
    }
    for (key, value) in &config.env {
        if key.is_empty() || key.len() > 128 || !key.as_bytes()[0].is_ascii_alphabetic() && key.as_bytes()[0] != b'_'
            || !key.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_') || value.len() > 8192 || value.contains('\0') {
            return Err(format!("Invalid MCP environment variable '{key}'."));
        }
    }
    if let Some(cwd) = config.cwd.as_deref() {
        if cwd.trim().is_empty() || cwd.len() > 4096 || cwd.contains('\0') {
            return Err("MCP working directory is invalid.".into());
        }
    }
    let timeout = config.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    if !(1000..=MAX_TIMEOUT_MS).contains(&timeout) {
        return Err(format!("MCP timeout must be between 1000 and {MAX_TIMEOUT_MS} ms."));
    }
    Ok(())
}

#[cfg(windows)]
fn command_for_server(config: &McpServerConfig) -> Result<Command, String> {
    let command_path = PathBuf::from(&config.command);
    let extension = command_path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if extension != "cmd" && extension != "bat" {
        return Ok(Command::new(&config.command));
    }
    // Windows shell shims (npx.cmd, npm.cmd) need cmd.exe. Reject shell metacharacters and
    // quote each configured argument; no interpolated user command string is accepted.
    let values = std::iter::once(config.command.as_str()).chain(config.args.iter().map(String::as_str));
    let mut parts = Vec::new();
    for value in values {
        if value.chars().any(|character| matches!(character, '&' | '|' | '<' | '>' | '^' | '%' | '!' | '\r' | '\n' | '"')) {
            return Err("MCP .cmd/.bat arguments cannot contain command-shell metacharacters.".into());
        }
        parts.push(format!("\"{}\"", value));
    }
    let mut command = Command::new("cmd.exe");
    command.args(["/D", "/S", "/C", &parts.join(" ")]);
    Ok(command)
}

#[cfg(not(windows))]
fn command_for_server(config: &McpServerConfig) -> Result<Command, String> {
    Ok(Command::new(&config.command))
}

fn load_config(app: &AppHandle) -> Result<McpConfig, String> {
    let path = mcp_config_file(app)?;
    if !path.is_file() { return Ok(McpConfig::default()); }
    let contents = fs::read_to_string(path).map_err(|error| format!("Could not read MCP configuration: {error}"))?;
    let config: McpConfig = serde_json::from_str(&contents).map_err(|error| format!("Invalid MCP server configuration: {error}"))?;
    validate_config(&config)?;
    Ok(config)
}

fn validate_config(config: &McpConfig) -> Result<(), String> {
    if config.mcp_servers.len() > MAX_SERVERS {
        return Err(format!("Titan supports up to {MAX_SERVERS} MCP servers."));
    }
    for (name, server) in &config.mcp_servers {
        validate_server_name(name)?;
        validate_server_config(server)?;
    }
    Ok(())
}

fn mcp_config_file(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|error| format!("Could not find Titan app data directory: {error}"))?;
    fs::create_dir_all(&folder).map_err(|error| format!("Could not create Titan app data directory: {error}"))?;
    Ok(folder.join("mcp-servers.json"))
}

fn save_config(app: &AppHandle, config: &McpConfig) -> Result<(), String> {
    validate_config(config)?;
    let path = mcp_config_file(app)?;
    let temporary = path.with_extension("json.tmp");
    let backup = path.with_extension("json.previous");
    let encoded = serde_json::to_vec_pretty(config).map_err(|error| error.to_string())?;
    fs::write(&temporary, encoded).map_err(|error| format!("Could not stage MCP configuration: {error}"))?;
    if backup.exists() { fs::remove_file(&backup).map_err(|error| error.to_string())?; }
    let had_previous = path.exists();
    if had_previous {
        fs::rename(&path, &backup).map_err(|error| format!("Could not prepare MCP configuration update: {error}"))?;
    }
    match fs::rename(&temporary, &path) {
        Ok(()) => { if had_previous { let _ = fs::remove_file(&backup); } Ok(()) }
        Err(error) => {
            if had_previous { let _ = fs::rename(&backup, &path); }
            let _ = fs::remove_file(&temporary);
            Err(format!("Could not update MCP configuration: {error}"))
        }
    }
}

fn configured_status(name: &str, config: &McpServerConfig, connected: Option<&McpConnection>) -> McpServerStatus {
    if let Some(connection) = connected { return connection.status(name, config); }
    McpServerStatus {
        name: name.to_string(),
        command: config.command.clone(),
        args: config.args.clone(),
        disabled: config.disabled,
        connected: false,
        tool_count: 0,
        tools: Vec::new(),
        server_name: None,
        server_version: None,
        protocol_version: None,
    }
}

#[tauri::command]
pub fn mcp_load_config(app: AppHandle) -> Result<String, String> {
    let config = load_config(&app)?;
    serde_json::to_string_pretty(&config).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn mcp_save_config(app: AppHandle, state: State<'_, McpState>, config_json: String) -> Result<(), String> {
    if config_json.len() > 256 * 1024 { return Err("MCP configuration is larger than 256 KB.".into()); }
    let config: McpConfig = serde_json::from_str(&config_json).map_err(|error| format!("Invalid MCP JSON: {error}"))?;
    validate_config(&config)?;
    stop_all(&state);
    save_config(&app, &config)
}

#[tauri::command]
pub fn mcp_server_status(app: AppHandle, state: State<'_, McpState>) -> Result<Vec<McpServerStatus>, String> {
    let config = load_config(&app)?;
    let mut connections = state.connections.lock().map_err(|_| "MCP connection state is unavailable.".to_string())?;
    let mut stopped = Vec::new();
    for (name, connection) in connections.iter_mut() {
        if connection.child.try_wait().map_err(|error| error.to_string())?.is_some() {
            stopped.push(name.clone());
        }
    }
    for name in stopped { connections.remove(&name); }
    Ok(config.mcp_servers.iter().map(|(name, server)| {
        configured_status(name, server, connections.get(name))
    }).collect())
}

#[tauri::command]
pub fn mcp_connect_server(app: AppHandle, state: State<'_, McpState>, server_name: String) -> Result<McpServerStatus, String> {
    validate_server_name(&server_name)?;
    let config = load_config(&app)?;
    let server = config.mcp_servers.get(&server_name).ok_or_else(|| format!("MCP server '{server_name}' is not configured."))?;
    if server.disabled { return Err(format!("MCP server '{server_name}' is disabled in configuration.")); }

    let mut connections = state.connections.lock().map_err(|_| "MCP connection state is unavailable.".to_string())?;
    if let Some(existing) = connections.get(&server_name) {
        return Ok(existing.status(&server_name, server));
    }
    let connection = McpConnection::spawn(server)?.connect_and_discover()?;
    let status = connection.status(&server_name, server);
    connections.insert(server_name, connection);
    Ok(status)
}

#[tauri::command]
pub fn mcp_disconnect_server(state: State<'_, McpState>, server_name: String) -> Result<(), String> {
    let mut connections = state.connections.lock().map_err(|_| "MCP connection state is unavailable.".to_string())?;
    connections.remove(&server_name);
    Ok(())
}

#[tauri::command]
pub fn mcp_disconnect_all(state: State<'_, McpState>) -> Result<(), String> {
    stop_all(&state);
    Ok(())
}

#[tauri::command]
pub fn mcp_call_tool(state: State<'_, McpState>, server_name: String, tool_name: String, arguments: Value) -> Result<Value, String> {
    validate_server_name(&server_name)?;
    if tool_name.trim().is_empty() || tool_name.len() > 256 || tool_name.contains('\0') {
        return Err("MCP tool name is invalid.".into());
    }
    let mut connections = state.connections.lock().map_err(|_| "MCP connection state is unavailable.".to_string())?;
    let connection = connections.get_mut(&server_name).ok_or_else(|| format!("MCP server '{server_name}' is not connected."))?;
    connection.call_tool(&tool_name, arguments)
}

pub fn stop_all(state: &McpState) {
    if let Ok(mut connections) = state.connections.lock() {
        connections.clear();
    }
}
