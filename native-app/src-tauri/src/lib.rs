use reqwest::{blocking::Client as BlockingClient, Client};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Write},
    net::TcpListener,
    path::{Component, Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use sysinfo::{Disks, System};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(target_os = "android")]
use tauri::path::BaseDirectory;
use tauri_plugin_dialog::DialogExt;
#[cfg(target_os = "android")]
use tauri_plugin_fs::FsExt;
use uuid::Uuid;
const MAX_TEXT_FILE: u64 = 1_000_000;
const MAX_BACKUP_RESTORE_BYTES: u64 = 128 * 1024 * 1024;
const MAX_BACKUP_HASH_SCAN_BYTES: u64 = 512 * 1024 * 1024;
const MAX_BACKUP_ENTRIES: usize = 250;
const MAX_TREE_ENTRIES: usize = 1800;
const SKIP_DIRS: &[&str] = &[".git", "node_modules", "dist", "build", "target", ".next", ".nuxt", ".venv", "venv", "__pycache__", "coverage", ".idea", ".gradle"];

#[derive(Default)]
struct AppState {
    project_root: Mutex<Option<PathBuf>>,
    runtime: Mutex<Option<RuntimeProcess>>,
    model_transfer: Mutex<Option<ModelTransfer>>,
    downloads: Arc<Mutex<HashMap<String, DownloadInfo>>>,
    download_controls: Arc<Mutex<HashMap<String, DownloadControl>>>,
    generations: Arc<Mutex<HashMap<String, tokio::sync::watch::Sender<bool>>>>,
    local_discovered_models: Mutex<HashMap<String, LocalModelDiscovery>>,
    pending_project_changes: Mutex<HashMap<String, StagedProjectChange>>,
}
struct RuntimeProcess {
    child: Option<Child>,
    token: Option<String>,
    base_url: String,
    model_id: String,
    backend: String,
}
impl Drop for RuntimeProcess {
    fn drop(&mut self) {
        if let Some(child) = self.child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
struct ModelTransfer {
    id: String,
    name: String,
    temporary_path: PathBuf,
    final_path: PathBuf,
    file: fs::File,
    expected_bytes: u64,
    written_bytes: u64,
}

#[derive(Clone)]
struct StagedProjectChange {
    project_root: PathBuf,
    relative_path: PathBuf,
    content: String,
    content_sha256: String,
    original_sha256: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LocalModelDiscovery {
    id: String,
    display_name: String,
    size_bytes: u64,
    source: String,
    path: String,
    importable: bool,
    reason: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HardwareProfile {
    os: String,
    arch: String,
    cpu_name: String,
    cpu_vendor: String,
    cpu_cores: usize,
    total_memory_bytes: u64,
    process_memory_bytes: Option<u64>,
    available_memory_bytes: u64,
    inference_devices: String,
    physical_cpu_cores: Option<usize>,
    logical_cpu_threads: usize,
    used_memory_bytes: u64,
    cpu_usage_percent: f32,
    gpu_devices: Vec<GpuDevice>,
    gpu_backend_status: String,
}

#[derive(Default)]
struct DxDiagGpuMemory {
    name: String,
    dedicated_memory_bytes: Option<u64>,
    shared_memory_bytes: Option<u64>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GpuDevice {
    name: String,
    vendor: String,
    dedicated_memory_bytes: Option<u64>,
    shared_memory_bytes: Option<u64>,
    driver_version: Option<String>,
    detection_method: String,
    inference_supported: bool,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DownloadInfo {
    id: String,
    repo_id: String,
    filename: String,
    local_name: String,
    status: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    speed_bytes_per_sec: Option<u64>,
    expected_size_bytes: Option<u64>,
    expected_sha256: Option<String>,
    integrity_status: String,
    error: Option<String>,
}

#[derive(Clone)]
struct DownloadControl {
    paused: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
    active: Arc<AtomicBool>,
}

impl DownloadControl {
    fn new() -> Self {
        Self {
            paused: Arc::new(AtomicBool::new(false)),
            cancelled: Arc::new(AtomicBool::new(false)),
            active: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HuggingFaceModelCard {
    repo_id: String,
    source_url: String,
    content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalRuntimeModel {
    model_id: String,
    size_bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalRuntimeStatus {
    provider: String,
    display_name: String,
    base_url: String,
    available: bool,
    status: String,
    models: Vec<LocalRuntimeModel>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ModelInfo {
    file_name: String,
    display_name: String,
    size_bytes: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeInfo {
    model_name: String,
    backend: String,
    startup_ms: u128,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectEntry {
    path: String,
    name: String,
    kind: String,
    size: u64,
}
#[derive(Serialize)]
struct ProjectTree { entries: Vec<ProjectEntry> }
#[derive(Serialize)]
struct TextFile { path: String, content: String, size: u64 }

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}
fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app_data(app)?.join("models");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}
fn runtime_binary_named(app: &AppHandle, requested_name: &str) -> Result<PathBuf, String> {
    if Path::new(requested_name).file_name().and_then(|value| value.to_str()) != Some(requested_name) {
        return Err("Invalid inference runtime name.".into());
    }
    let mut candidates = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        candidates.push(resources.join("resources").join(requested_name));
        candidates.push(resources.join(requested_name));
    }
    #[cfg(target_os = "android")]
    {
        if requested_name != "llama-server" {
            return Err("GPU runtimes are not bundled for Android. Use the CPU runtime.".into());
        }
        let target = app_data(app)?.join(requested_name);
        if !target.is_file() {
            let resource = app.path().resolve("resources/llama-server", BaseDirectory::Resource)
                .map_err(|error| format!("Android runtime resource path is unavailable: {error}"))?;
            let bytes = app.fs().read(&resource)
                .map_err(|error| format!("Could not read bundled Android inference runtime: {error}"))?;
            fs::write(&target, bytes).map_err(|error| format!("Could not stage Android inference runtime: {error}"))?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut permissions = fs::metadata(&target).map_err(|error| error.to_string())?.permissions();
            permissions.set_mode(0o700);
            fs::set_permissions(&target, permissions).map_err(|error| error.to_string())?;
        }
        return Ok(target);
    }
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join(requested_name));
        }
    }
    candidates.into_iter().find(|path| path.is_file()).ok_or_else(|| {
        format!("Native inference engine '{requested_name}' is missing. This release may not include the requested backend.")
    })
}

fn runtime_binary(app: &AppHandle) -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    runtime_binary_named(app, name)
}

fn gpu_runtime_binary(app: &AppHandle) -> Result<(PathBuf, String), String> {
    #[cfg(target_os = "windows")]
    {
        return Ok((runtime_binary_named(app, "llama-server-vulkan.exe")?, "Vulkan GPU".into()));
    }
    #[cfg(target_os = "linux")]
    {
        return Ok((runtime_binary_named(app, "llama-server-vulkan")?, "Vulkan GPU".into()));
    }
    #[cfg(target_os = "macos")]
    {
        return Ok((runtime_binary_named(app, "llama-server-metal")?, "Metal GPU".into()));
    }
    #[allow(unreachable_code)]
    Err("This platform does not have a bundled GPU inference runtime.".into())
}

fn list_runtime_devices(binary: &Path) -> Result<String, String> {
    let mut command = Command::new(binary);
    command.arg("--list-devices").stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(target_os = "linux")]
    if binary.file_name().and_then(|name| name.to_str()).map(|name| name.contains("vulkan")).unwrap_or(false) {
        if let Some(resources) = binary.parent() {
            let existing = std::env::var("LD_LIBRARY_PATH").unwrap_or_default();
            let combined = if existing.is_empty() {
                resources.to_string_lossy().to_string()
            } else {
                format!("{}:{}", resources.display(), existing)
            };
            command.env("LD_LIBRARY_PATH", combined);
        }
    }
    let output = command.output()
        .map_err(|error| format!("Could not enumerate runtime devices: {error}"))?;
    let mut text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !stderr.is_empty() {
        if !text.is_empty() { text.push('\n'); }
        text.push_str(&stderr);
    }
    if !output.status.success() {
        return Err(format!("Runtime device enumeration failed: {}", text.chars().take(1200).collect::<String>()));
    }
    Ok(text)
}


fn gpu_vendor_from_text(name: &str) -> String {
    let value = name.to_ascii_lowercase();
    if value.contains("nvidia") || value.contains("geforce") || value.contains("quadro") {
        "NVIDIA".into()
    } else if value.contains("amd") || value.contains("radeon") || value.contains("advanced micro devices") {
        "AMD".into()
    } else if value.contains("intel") {
        "Intel".into()
    } else if value.contains("apple") || value.contains("metal") {
        "Apple".into()
    } else {
        "Unknown".into()
    }
}

fn parse_dxdiag_memory_value(value: &str) -> Option<u64> {
    let mut parts = value.trim().split_whitespace();
    let number = parts.next()?.replace(',', "").parse::<f64>().ok()?;
    let unit = parts.next()?.to_ascii_lowercase();
    let multiplier = match unit.as_str() {
        "kb" => 1024.0,
        "mb" => 1024.0 * 1024.0,
        "gb" => 1024.0 * 1024.0 * 1024.0,
        _ => return None,
    };
    if !number.is_finite() || number <= 0.0 { return None; }
    Some((number * multiplier).round() as u64)
}

fn parse_dxdiag_memory_report(report: &str) -> Vec<DxDiagGpuMemory> {
    let mut devices = Vec::new();
    let mut current: Option<DxDiagGpuMemory> = None;
    for line in report.lines() {
        let line = line.trim();
        if let Some(name) = line.strip_prefix("Card name:") {
            if let Some(device) = current.take() { devices.push(device); }
            current = Some(DxDiagGpuMemory {
                name: name.trim().to_string(),
                ..DxDiagGpuMemory::default()
            });
        } else if let Some(value) = line.strip_prefix("Dedicated Memory:") {
            if let Some(device) = current.as_mut() {
                device.dedicated_memory_bytes = parse_dxdiag_memory_value(value);
            }
        } else if let Some(value) = line.strip_prefix("Shared Memory:") {
            if let Some(device) = current.as_mut() {
                device.shared_memory_bytes = parse_dxdiag_memory_value(value);
            }
        }
    }
    if let Some(device) = current { devices.push(device); }
    devices.into_iter().filter(|device| !device.name.is_empty()).collect()
}

#[cfg(target_os = "windows")]
fn decode_dxdiag_report(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xff, 0xfe]) {
        let values = bytes[2..].chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect::<Vec<_>>();
        String::from_utf16_lossy(&values)
    } else if bytes.starts_with(&[0xfe, 0xff]) {
        let values = bytes[2..].chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect::<Vec<_>>();
        String::from_utf16_lossy(&values)
    } else {
        String::from_utf8_lossy(bytes).to_string()
    }
}

#[cfg(target_os = "windows")]
fn read_dxdiag_gpu_memory() -> Vec<DxDiagGpuMemory> {
    let report_path = std::env::temp_dir().join(format!("titan-dxdiag-{}.txt", Uuid::new_v4()));
    let path_arg = report_path.to_string_lossy().to_string();
    let _ = Command::new("dxdiag")
        .args(["/t", path_arg.as_str()])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .status();
    let started = Instant::now();
    let mut report = None;
    while started.elapsed() < Duration::from_secs(4) {
        if let Ok(bytes) = fs::read(&report_path) {
            let content = decode_dxdiag_report(&bytes);
            if content.contains("Display Devices") && content.contains("Card name:") {
                report = Some(content);
                break;
            }
        }
        thread::sleep(Duration::from_millis(100));
    }
    let _ = fs::remove_file(&report_path);
    report.map(|content| parse_dxdiag_memory_report(&content)).unwrap_or_default()
}

#[cfg(target_os = "windows")]
fn detect_gpu_devices() -> Vec<GpuDevice> {
    let script = "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress";
    let output = match Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
    {
        Ok(output) if output.status.success() => output,
        _ => return Vec::new(),
    };
    let parsed: Value = match serde_json::from_slice(&output.stdout) {
        Ok(value) => value,
        Err(_) => return Vec::new(),
    };
    // AdapterRAM is a 32-bit WMI value and cannot reliably report modern GPUs
    // with more than 4 GiB of dedicated memory. DxDiag supplies per-adapter
    // dedicated and shared memory without treating shared RAM as VRAM.
    let dxdiag = read_dxdiag_gpu_memory();
    let rows = parsed.as_array().cloned().unwrap_or_else(|| vec![parsed]);
    rows.into_iter().filter_map(|row| {
        let name = row.get("Name")?.as_str()?.trim().to_string();
        if name.is_empty() { return None; }
        let details = dxdiag.iter().find(|item| {
            let detected = normalize_device_name(&name);
            let reported = normalize_device_name(&item.name);
            !detected.is_empty() && (detected == reported || detected.contains(&reported) || reported.contains(&detected))
        });
        let wmi_memory = row.get("AdapterRAM")
            .and_then(|value| value.as_u64().or_else(|| value.as_str()?.parse::<u64>().ok()))
            .filter(|value| *value > 0 && *value < 4_294_967_295);
        let dedicated_memory_bytes = details.and_then(|item| item.dedicated_memory_bytes).or(wmi_memory);
        let shared_memory_bytes = details.and_then(|item| item.shared_memory_bytes);
        let driver_version = row.get("DriverVersion").and_then(Value::as_str).map(str::to_string);
        Some(GpuDevice {
            vendor: gpu_vendor_from_text(&name),
            name,
            dedicated_memory_bytes,
            shared_memory_bytes,
            driver_version,
            detection_method: if details.is_some() { "Windows DxDiag + Win32_VideoController".into() } else { "Windows Win32_VideoController".into() },
            inference_supported: false,
        })
    }).collect()
}

#[cfg(target_os = "linux")]
fn detect_gpu_devices() -> Vec<GpuDevice> {
    let mut devices = Vec::new();
    if let Ok(entries) = fs::read_dir("/sys/class/drm") {
        for entry in entries.flatten() {
            let card = entry.file_name().to_string_lossy().to_string();
            if !card.starts_with("card") || !card[4..].chars().all(|value| value.is_ascii_digit()) {
                continue;
            }
            let device = entry.path().join("device");
            let vendor_id = fs::read_to_string(device.join("vendor")).unwrap_or_default().trim().to_string();
            let device_id = fs::read_to_string(device.join("device")).unwrap_or_default().trim().to_string();
            if vendor_id.is_empty() { continue; }
            let vendor = match vendor_id.as_str() {
                "0x10de" => "NVIDIA",
                "0x1002" => "AMD",
                "0x8086" => "Intel",
                _ => "Unknown",
            }.to_string();
            let product = fs::read_to_string(device.join("product_name")).ok()
                .map(|value| value.trim().to_string()).filter(|value| !value.is_empty());
            let name = product.unwrap_or_else(|| format!("{vendor} GPU ({vendor_id}:{device_id})"));
            let dedicated_memory_bytes = fs::read_to_string(device.join("mem_info_vram_total")).ok()
                .and_then(|value| value.trim().parse::<u64>().ok()).filter(|value| *value > 0);
            let driver_version = fs::read_to_string(device.join("driver/module/version")).ok()
                .map(|value| value.trim().to_string());
            devices.push(GpuDevice {
                name,
                vendor,
                dedicated_memory_bytes,
                shared_memory_bytes: None,
                driver_version,
                detection_method: "Linux DRM sysfs".into(),
                inference_supported: false,
            });
        }
    }
    if devices.is_empty() {
        if let Ok(output) = Command::new("lspci").args(["-mm", "-nn"]).output() {
            for line in String::from_utf8_lossy(&output.stdout).lines()
                .filter(|line| line.contains("VGA compatible controller") ||
                    line.contains("3D controller") || line.contains("Display controller"))
            {
                let quoted: Vec<&str> = line.split('"').collect();
                let name = quoted.iter().rev().find(|value| {
                    let value = value.trim();
                    !value.is_empty() && (value.to_ascii_lowercase().contains("radeon") ||
                        value.to_ascii_lowercase().contains("geforce") ||
                        value.to_ascii_lowercase().contains("intel") ||
                        value.to_ascii_lowercase().contains("nvidia"))
                }).unwrap_or(&line).trim().to_string();
                if !name.is_empty() {
                    devices.push(GpuDevice {
                        vendor: gpu_vendor_from_text(&name),
                        name,
                        dedicated_memory_bytes: None,
                        shared_memory_bytes: None,
                        driver_version: None,
                        detection_method: "Linux lspci".into(),
                        inference_supported: false,
                    });
                }
            }
        }
    }
    if devices.iter().any(|device| device.vendor == "NVIDIA") {
        if let Ok(output) = Command::new("nvidia-smi")
            .args(["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"])
            .output()
        {
            if output.status.success() {
                let rows: Vec<String> = String::from_utf8_lossy(&output.stdout).lines().map(str::to_string).collect();
                for (index, row) in rows.iter().enumerate() {
                    let columns: Vec<&str> = row.split(',').map(str::trim).collect();
                    if let Some(device) = devices.iter_mut().filter(|device| device.vendor == "NVIDIA").nth(index) {
                        if columns.len() >= 3 {
                            device.name = columns[0].to_string();
                            device.dedicated_memory_bytes = columns[1].parse::<u64>().ok().map(|mb| mb * 1024 * 1024);
                            device.driver_version = Some(columns[2].to_string());
                            device.detection_method = "Linux DRM + nvidia-smi".into();
                        }
                    }
                }
            }
        }
    }
    devices
}

#[cfg(target_os = "macos")]
fn detect_gpu_devices() -> Vec<GpuDevice> {
    let output = match Command::new("system_profiler").args(["SPDisplaysDataType", "-json"]).output() {
        Ok(output) if output.status.success() => output,
        _ => return Vec::new(),
    };
    let parsed: Value = match serde_json::from_slice(&output.stdout) {
        Ok(value) => value,
        Err(_) => return Vec::new(),
    };
    parsed.get("SPDisplaysDataType").and_then(Value::as_array).cloned().unwrap_or_default()
        .into_iter().filter_map(|row| {
            let name = row.get("sppci_model").or_else(|| row.get("_name"))
                .and_then(Value::as_str)?.trim().to_string();
            if name.is_empty() { return None; }
            let memory_text = row.get("spdisplays_vram").and_then(Value::as_str).unwrap_or("");
            let parts: Vec<&str> = memory_text.split_whitespace().collect();
            let amount = parts.first().and_then(|value| value.parse::<u64>().ok());
            let dedicated_memory_bytes = match (amount, parts.get(1)) {
                (Some(value), Some(unit)) if unit.eq_ignore_ascii_case("gb") => Some(value * 1024 * 1024 * 1024),
                (Some(value), Some(unit)) if unit.eq_ignore_ascii_case("mb") => Some(value * 1024 * 1024),
                _ => None,
            };
            Some(GpuDevice {
                vendor: gpu_vendor_from_text(&name),
                name,
                dedicated_memory_bytes,
                shared_memory_bytes: None,
                driver_version: None,
                detection_method: "macOS system_profiler".into(),
                inference_supported: false,
            })
        }).collect()
}

#[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
fn detect_gpu_devices() -> Vec<GpuDevice> { Vec::new() }

fn normalize_device_name(name: &str) -> String {
    name.to_ascii_lowercase().chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .collect()
}

fn runtime_matches_gpu(runtime_devices: &str, device: &GpuDevice) -> bool {
    let runtime = normalize_device_name(runtime_devices);
    if runtime.is_empty() { return false; }
    let name = normalize_device_name(&device.name);
    if name.len() >= 5 && runtime.contains(&name) { return true; }
    let vendor = device.vendor.to_ascii_lowercase();
    let model_tokens = device.name.to_ascii_lowercase().split_whitespace()
        .filter(|token| token.chars().any(|character| character.is_ascii_digit()))
        .map(|token| normalize_device_name(token))
        .filter(|token| token.len() >= 2)
        .collect::<Vec<_>>();
    !model_tokens.is_empty() && runtime.contains(&vendor) &&
        model_tokens.iter().any(|token| runtime.contains(token))
}
#[derive(Clone)]
struct ProjectTaskSpec {
    program: &'static str,
    args: Vec<&'static str>,
    label: &'static str,
}

const PROJECT_TASK_TIMEOUT: Duration = Duration::from_secs(180);
const PROJECT_TASK_OUTPUT_LIMIT: usize = 64 * 1024;

fn project_task_spec(task: &str, root: &Path) -> Result<ProjectTaskSpec, String> {
    match task {
        "node-test" => {
            if !root.join("package.json").is_file() {
                return Err("Node test task requires a package.json in the opened project root.".into());
            }
            Ok(ProjectTaskSpec {
                program: "node",
                args: vec!["--test"],
                label: "Node.js test suite",
            })
        }
        "cargo-check" => {
            if !root.join("Cargo.toml").is_file() {
                return Err("Cargo check requires a Cargo.toml in the opened project root.".into());
            }
            Ok(ProjectTaskSpec {
                program: "cargo",
                args: vec!["check"],
                label: "Cargo check",
            })
        }
        "cargo-test" => {
            if !root.join("Cargo.toml").is_file() {
                return Err("Cargo tests require a Cargo.toml in the opened project root.".into());
            }
            Ok(ProjectTaskSpec {
                program: "cargo",
                args: vec!["test", "--lib"],
                label: "Cargo library tests",
            })
        }
        _ => Err("Unknown project task. Allowed tasks: node-test, cargo-check, cargo-test.".into()),
    }
}

fn read_task_output<R: Read>(mut reader: R, limit: usize) -> std::io::Result<(String, bool)> {
    let mut captured = Vec::with_capacity(limit.min(8192));
    let mut buffer = [0u8; 8192];
    let mut truncated = false;
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 { break; }
        let remaining = limit.saturating_sub(captured.len());
        let copy = count.min(remaining);
        if copy > 0 {
            captured.extend_from_slice(&buffer[..copy]);
        }
        if copy < count { truncated = true; }
    }
    Ok((String::from_utf8_lossy(&captured).to_string(), truncated))
}

fn project_task_environment(command: &mut Command) {
    // Project tasks may execute project scripts. Do not forward cloud API tokens,
    // proxy credentials or arbitrary application environment variables.
    command.env_clear();
    for key in [
        "PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR",
        "TEMP", "TMP", "TMPDIR", "APPDATA", "LOCALAPPDATA",
        "LANG", "LC_ALL", "CARGO_HOME", "RUSTUP_HOME",
    ] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
}

#[tauri::command]
fn project_run_task(task: String, state: State<'_, AppState>) -> Result<Value, String> {
    let root = root_path(&state)?.canonicalize()
        .map_err(|error| format!("Selected project root is unavailable: {error}"))?;
    if !root.is_dir() {
        return Err("Selected project root is not a directory.".into());
    }
    let spec = project_task_spec(&task, &root)?;
    let mut command = Command::new(spec.program);
    command.args(&spec.args)
        .current_dir(&root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    project_task_environment(&mut command);

    let started = Instant::now();
    let mut child = command.spawn().map_err(|error| {
        format!("Could not start {} ({}): {error}. Check that the tool is installed and available on PATH.", spec.label, spec.program)
    })?;
    let stdout = child.stdout.take().ok_or("Could not capture project task stdout.")?;
    let stderr = child.stderr.take().ok_or("Could not capture project task stderr.")?;
    let stdout_reader = thread::spawn(move || read_task_output(stdout, PROJECT_TASK_OUTPUT_LIMIT));
    let stderr_reader = thread::spawn(move || read_task_output(stderr, PROJECT_TASK_OUTPUT_LIMIT));

    let (status, timed_out) = loop {
        match child.try_wait().map_err(|error| format!("Could not inspect project task process: {error}"))? {
            Some(status) => break (status, false),
            None if started.elapsed() >= PROJECT_TASK_TIMEOUT => {
                let _ = child.kill();
                let status = child.wait().map_err(|error| format!("Could not stop timed-out project task: {error}"))?;
                break (status, true);
            }
            None => thread::sleep(Duration::from_millis(100)),
        }
    };

    let (stdout, stdout_truncated) = stdout_reader.join()
        .map_err(|_| "Project task stdout reader stopped unexpectedly.".to_string())?
        .map_err(|error| format!("Could not read project task stdout: {error}"))?;
    let (stderr, stderr_truncated) = stderr_reader.join()
        .map_err(|_| "Project task stderr reader stopped unexpectedly.".to_string())?
        .map_err(|error| format!("Could not read project task stderr: {error}"))?;
    let duration_ms = started.elapsed().as_millis();
    let exit_code = status.code();
    Ok(serde_json::json!({
        "task": task,
        "label": spec.label,
        "program": spec.program,
        "args": spec.args,
        "workingDirectory": root.to_string_lossy(),
        "exitCode": exit_code,
        "success": status.success() && !timed_out,
        "timedOut": timed_out,
        "durationMs": duration_ms,
        "stdout": stdout,
        "stderr": stderr,
        "outputTruncated": stdout_truncated || stderr_truncated,
        "outputLimitBytesPerStream": PROJECT_TASK_OUTPUT_LIMIT,
        "timeoutSeconds": PROJECT_TASK_TIMEOUT.as_secs()
    }))
}

fn root_path(state: &AppState) -> Result<PathBuf, String> {
    state.project_root.lock().map_err(|_| "Project state lock failed".to_string())?.clone().ok_or_else(|| "Open a project folder first.".to_string())
}
fn safe_relative(raw: &str) -> Result<PathBuf, String> {
    let path = Path::new(raw);
    if raw.trim().is_empty() || path.is_absolute() { return Err("A non-empty relative project path is required.".into()); }
    let mut clean = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(value) => clean.push(value),
            Component::CurDir => {},
            _ => return Err("Unsafe path rejected. Parent and root path segments are not allowed.".into()),
        }
    }
    if clean.as_os_str().is_empty() { return Err("Empty project path rejected.".into()); }
    Ok(clean)
}
fn checked_target(root: &Path, relative: &Path, allow_missing: bool) -> Result<PathBuf, String> {
    let root = root.canonicalize().map_err(|e| format!("Project root is unavailable: {e}"))?;
    let parts: Vec<_> = relative.components().filter_map(|c| match c { Component::Normal(v) => Some(v.to_os_string()), _ => None }).collect();
    if parts.is_empty() { return Err("Empty project path rejected.".into()); }
    let mut parent = root.clone();
    for part in parts.iter().take(parts.len()-1) {
        let next = parent.join(part);
        if next.exists() {
            let canonical = next.canonicalize().map_err(|e| e.to_string())?;
            if !canonical.starts_with(&root) || !canonical.is_dir() { return Err("Project path crosses an invalid folder or symbolic link.".into()); }
            parent = canonical;
        } else if allow_missing {
            fs::create_dir(&next).map_err(|e| e.to_string())?;
            parent = next.canonicalize().map_err(|e| e.to_string())?;
            if !parent.starts_with(&root) { return Err("Destination escapes the selected project root.".into()); }
        } else {
            return Err("Project folder does not exist.".into());
        }
    }
    let target = parent.join(parts.last().unwrap());
    if target.exists() {
        let canonical = target.canonicalize().map_err(|e| e.to_string())?;
        if !canonical.starts_with(&root) { return Err("Project path escapes the selected root.".into()); }
        if canonical.is_dir() { return Err("This operation expects a file, not a directory.".into()); }
        Ok(canonical)
    } else if allow_missing { Ok(target) } else { Err("Project file does not exist.".into()) }
}
fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect::<String>()
}

fn approval_hash_matches(approved_sha256: &str, content: &str, expected_sha256: &str) -> bool {
    approved_sha256 == expected_sha256 && sha256_hex(content.as_bytes()) == expected_sha256
}

fn original_file_hash_matches(current_sha256: Option<&str>, original_sha256: Option<&str>) -> bool {
    current_sha256 == original_sha256
}

// Resolve an existing or new file without creating parent folders. Staging must have
// no project side-effects until the user approves the exact contents.
fn checked_target_readonly(root: &Path, relative: &Path) -> Result<PathBuf, String> {
    let root = root.canonicalize().map_err(|error| format!("Project root is unavailable: {error}"))?;
    let parts: Vec<_> = relative.components().filter_map(|component| match component {
        Component::Normal(value) => Some(value.to_os_string()),
        _ => None,
    }).collect();
    if parts.is_empty() { return Err("Empty project path rejected.".into()); }
    let mut parent = root.clone();
    for part in parts.iter().take(parts.len() - 1) {
        let next = parent.join(part);
        let metadata = fs::symlink_metadata(&next)
            .map_err(|_| "The destination folder must already exist before staging a file change.".to_string())?;
        if metadata.file_type().is_symlink() {
            return Err("Project paths cannot cross symbolic links.".into());
        }
        let canonical = next.canonicalize().map_err(|error| error.to_string())?;
        if !canonical.starts_with(&root) || !canonical.is_dir() {
            return Err("Project path crosses an invalid folder or symbolic link.".into());
        }
        parent = canonical;
    }
    let target = parent.join(parts.last().unwrap());
    match fs::symlink_metadata(&target) {
        Ok(metadata) => {
            if metadata.file_type().is_symlink() {
                return Err("Symbolic-link targets cannot be edited through project approval.".into());
            }
            if metadata.is_dir() {
                return Err("This operation expects a file, not a directory.".into());
            }
            let canonical = target.canonicalize().map_err(|error| error.to_string())?;
            if !canonical.starts_with(&root) {
                return Err("Project path escapes the selected root.".into());
            }
            Ok(canonical)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(target),
        Err(error) => Err(format!("Could not inspect project destination: {error}")),
    }
}

fn checked_directory_target(root: &Path, relative: &Path) -> Result<PathBuf, String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let parts: Vec<_> = relative.components().filter_map(|c| match c { Component::Normal(v) => Some(v.to_os_string()), _ => None }).collect();
    if parts.is_empty() { return Err("Empty folder path rejected.".into()); }
    let mut current = root.clone();
    for part in parts {
        let next = current.join(part);
        if next.exists() {
            let canonical = next.canonicalize().map_err(|e| e.to_string())?;
            if !canonical.starts_with(&root) || !canonical.is_dir() { return Err("Folder path crosses an invalid folder or symbolic link.".into()); }
            current = canonical;
        } else {
            fs::create_dir(&next).map_err(|e| e.to_string())?;
            current = next.canonicalize().map_err(|e| e.to_string())?;
            if !current.starts_with(&root) { return Err("Folder path escapes the selected project.".into()); }
        }
    }
    Ok(current)
}

fn backup_relative_parts(raw: &str) -> Result<(String, PathBuf, u128), String> {
    let relative = safe_relative(raw)?;
    let mut components = relative.components();
    let session = components.next().and_then(|component| match component {
        Component::Normal(value) => value.to_str().map(str::to_owned),
        _ => None,
    }).ok_or("Backup identifier must start with a backup session folder.")?;
    let (stamp, _label) = session.split_once('-')
        .ok_or("Backup session folder has an invalid timestamp label.")?;
    let timestamp_ms = stamp.parse::<u128>()
        .map_err(|_| "Backup session timestamp is invalid.")?;
    let mut source_relative = PathBuf::new();
    for component in components {
        match component {
            Component::Normal(value) => source_relative.push(value),
            _ => return Err("Backup identifier contains an unsafe path segment.".into()),
        }
    }
    if source_relative.as_os_str().is_empty() {
        return Err("Backup identifier must include the original file path.".into());
    }
    Ok((session, source_relative, timestamp_ms))
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|error| format!("Could not open backup file: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let count = file.read(&mut buffer).map_err(|error| format!("Could not read backup file: {error}"))?;
        if count == 0 { break; }
        hasher.update(&buffer[..count]);
    }
    Ok(hasher.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
}

fn collect_backup_files(
    backup_root: &Path,
    session_root: &Path,
    current: &Path,
    session_name: &str,
    timestamp_ms: u128,
    output: &mut Vec<Value>,
    hashed_bytes: &mut u64,
    depth: usize,
) -> Result<(), String> {
    if depth > 12 || output.len() >= MAX_BACKUP_ENTRIES { return Ok(()); }
    for entry in fs::read_dir(current).map_err(|error| format!("Could not read backup history: {error}"))? {
        if output.len() >= MAX_BACKUP_ENTRIES { break; }
        let entry = match entry { Ok(value) => value, Err(_) => continue };
        let file_type = match entry.file_type() { Ok(value) => value, Err(_) => continue };
        if file_type.is_symlink() { continue; }
        let path = entry.path();
        if file_type.is_dir() {
            collect_backup_files(backup_root, session_root, &path, session_name, timestamp_ms, output, hashed_bytes, depth + 1)?;
            continue;
        }
        if !file_type.is_file() { continue; }
        let canonical = match path.canonicalize() { Ok(value) => value, Err(_) => continue };
        if !canonical.starts_with(session_root) || !canonical.starts_with(backup_root) { continue; }
        let source_relative = match canonical.strip_prefix(session_root) { Ok(value) => value, Err(_) => continue };
        if source_relative.as_os_str().is_empty() { continue; }
        let backup_relative = match canonical.strip_prefix(backup_root) { Ok(value) => value, Err(_) => continue };
        let metadata = match fs::metadata(&canonical) { Ok(value) => value, Err(_) => continue };
        let checksum = if metadata.len() <= MAX_BACKUP_RESTORE_BYTES
            && hashed_bytes.checked_add(metadata.len()).is_some_and(|total| total <= MAX_BACKUP_HASH_SCAN_BYTES)
        {
            *hashed_bytes += metadata.len();
            Some(sha256_file(&canonical)?)
        } else {
            None
        };
        output.push(serde_json::json!({
            "backupId": backup_relative.to_string_lossy().replace('\\', "/"),
            "sourcePath": source_relative.to_string_lossy().replace('\\', "/"),
            "session": session_name,
            "timestampMs": timestamp_ms,
            "sizeBytes": metadata.len(),
            "sha256": checksum,
            "restorable": checksum.is_some()
        }));
    }
    Ok(())
}

fn backup_file(root: &Path, source: &Path, label: &str) -> Result<PathBuf, String> {
    let relative = source.strip_prefix(root).map_err(|_| "Backup source is outside project root")?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let backup = root.join(".titan-backups").join(format!("{stamp}-{label}-{}", Uuid::new_v4())).join(relative);
    let parent = backup.parent().ok_or("Invalid backup path")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    fs::copy(source, &backup).map_err(|e| format!("Backup failed: {e}"))?;
    Ok(backup)
}
fn is_text_extension(path: &Path) -> bool {
    matches!(path.extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase().as_str(),
        "txt"|"md"|"markdown"|"rs"|"c"|"cc"|"cpp"|"h"|"hpp"|"py"|"js"|"mjs"|"ts"|"tsx"|"jsx"|"html"|"css"|"json"|"toml"|"yaml"|"yml"|"xml"|"sh"|"bat"|"ps1"|"sql"|"java"|"kt"|"gradle"|"cmake"|"ini"|"cfg"|"log"|"svelte"|"vue"|"go"|"dart"|"swift"|"php"|"rb")
}

fn is_text_file_path(path: &Path) -> bool {
    let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("");
    matches!(name, ".gitignore" | ".gitattributes" | ".editorconfig" | ".dockerignore" |
        ".env.example" | ".env.sample" | "Dockerfile" | "Makefile" | "Justfile" |
        "Procfile" | "LICENSE" | "NOTICE")
        || is_text_extension(path)
}


#[tauri::command]
fn get_hardware_profile(app: AppHandle) -> Result<HardwareProfile, String> {
    let mut system = System::new_all();
    system.refresh_all();
    // sysinfo needs two CPU samples to calculate a meaningful utilization rate.
    system.refresh_cpu_usage();
    thread::sleep(Duration::from_millis(180));
    system.refresh_cpu_usage();
    let cpu_name = system.cpus().first()
        .map(|cpu| cpu.brand().to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "CPU information restricted".into());
    let cpu_vendor = system.cpus().first()
        .map(|cpu| cpu.vendor_id().to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "Unknown".into());
    let process_memory_bytes = system.process(sysinfo::Pid::from_u32(std::process::id()))
        .map(|process| process.memory());
    let logical_cpu_threads = system.cpus().len();
    let physical_cpu_cores = system.physical_core_count();
    let total_memory_bytes = system.total_memory();
    let available_memory_bytes = system.available_memory();
    let mut gpu_devices = detect_gpu_devices();
    let cpu_binary = runtime_binary(&app);
    let cpu_devices = cpu_binary.as_ref().ok().and_then(|binary| list_runtime_devices(binary).ok()).unwrap_or_else(|| "CPU backend".into());

    let gpu_backend_status;
    let inference_devices;
    match gpu_runtime_binary(&app) {
        Ok((binary, backend_name)) => {
            match list_runtime_devices(&binary) {
                Ok(devices_text) => {
                    let mut supported_names = Vec::new();
                    for device in gpu_devices.iter_mut() {
                        let supported = runtime_matches_gpu(&devices_text, device);
                        device.inference_supported = supported;
                        if supported { supported_names.push(device.name.clone()); }
                    }
                    if supported_names.is_empty() {
                        gpu_backend_status = format!("{backend_name} runtime is bundled, but it did not enumerate a matching usable GPU. CPU fallback is active.");
                        inference_devices = cpu_devices;
                    } else {
                        gpu_backend_status = format!("{backend_name} available: {}", supported_names.join(", "));
                        inference_devices = devices_text;
                    }
                }
                Err(error) => {
                    gpu_backend_status = format!("GPU runtime is bundled but unavailable on this device: {error}. CPU fallback is active.");
                    inference_devices = cpu_devices;
                }
            }
        }
        Err(error) => {
            gpu_backend_status = format!("GPU backend unavailable on this platform/build: {error}. CPU fallback is active.");
            inference_devices = cpu_devices;
        }
    }
    Ok(HardwareProfile {
        os: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
        cpu_name,
        cpu_vendor,
        cpu_cores: logical_cpu_threads,
        total_memory_bytes,
        process_memory_bytes,
        available_memory_bytes,
        inference_devices,
        physical_cpu_cores,
        logical_cpu_threads,
        used_memory_bytes: total_memory_bytes.saturating_sub(available_memory_bytes),
        cpu_usage_percent: system.global_cpu_usage(),
        gpu_devices,
        gpu_backend_status,
    })
}
#[tauri::command]
fn pick_project_folder(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    { let _ = (app, state); return Err("Android does not provide a native folder picker in this app build. Create a Titan workspace project instead; Android folder access uses a different Storage Access Framework flow.".into()); }
    #[cfg(not(target_os = "android"))]
    {
        let picked = app.dialog().file().blocking_pick_folder().ok_or_else(|| "Folder selection cancelled.".to_string())?;
        let path = picked.into_path().map_err(|e| e.to_string())?;
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !canonical.is_dir() { return Err("Selected item is not a folder.".into()); }
        *state.project_root.lock().map_err(|_| "Project state lock failed".to_string())? = Some(canonical.clone());
        Ok(serde_json::json!({"path": canonical.to_string_lossy(), "kind":"external-folder"}))
    }
}

#[tauri::command]
fn create_workspace_project(name: String, app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let clean = name.trim();
    if clean.is_empty() || clean.len() > 64 { return Err("Project name must be between 1 and 64 characters.".into()); }
    let slug = clean.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect::<String>().trim_matches('-').to_string();
    if slug.is_empty() { return Err("Project name must contain at least one letter or number.".into()); }
    let root = app_data(&app)?.join("projects").join(&slug);
    fs::create_dir_all(&root).map_err(|e| format!("Could not create workspace project: {e}"))?;
    let canonical = root.canonicalize().map_err(|e| e.to_string())?;
    *state.project_root.lock().map_err(|_| "Project state lock failed".to_string())? = Some(canonical.clone());
    Ok(serde_json::json!({"path":canonical.to_string_lossy(),"kind":"titan-workspace","name":clean}))
}

fn should_skip_project_entry(name: &str, is_directory: bool) -> bool {
    if SKIP_DIRS.iter().any(|value| value.eq_ignore_ascii_case(name))
        || name.eq_ignore_ascii_case(".titan-backups")
    { return true; }
    if !name.starts_with('.') { return false; }
    if is_directory { return !matches!(name, ".github" | ".vscode"); }
    !matches!(name, ".gitignore" | ".gitattributes" | ".editorconfig" | ".dockerignore" | ".env.example" | ".env.sample")
}

fn walk_project(root: &Path, folder: &Path, prefix: &str, out: &mut Vec<ProjectEntry>, depth: usize) -> Result<(), String> {
    if depth > 7 || out.len() >= MAX_TREE_ENTRIES { return Ok(()); }
    let entries = fs::read_dir(folder).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        if out.len() >= MAX_TREE_ENTRIES { break; }
        let name = entry.file_name().to_string_lossy().to_string();
        let path = entry.path();
        let ty = match entry.file_type() { Ok(v) => v, Err(_) => continue };
        if should_skip_project_entry(&name, ty.is_dir()) { continue; }
        if ty.is_symlink() { continue; }
        let relative = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
        if ty.is_dir() {
            out.push(ProjectEntry { path: relative.clone(), name, kind: "directory".into(), size: 0 });
            walk_project(root, &path, &relative, out, depth + 1)?;
        } else if ty.is_file() {
            let meta = match entry.metadata() { Ok(v) => v, Err(_) => continue };
            out.push(ProjectEntry { path: relative, name, kind: "file".into(), size: meta.len() });
        }
    }
    let _ = root;
    Ok(())
}
#[tauri::command]
fn project_tree(state: State<'_, AppState>) -> Result<ProjectTree, String> {
    let root = root_path(&state)?;
    let mut entries = Vec::new();
    walk_project(&root, &root, "", &mut entries, 0)?;
    Ok(ProjectTree { entries })
}
#[tauri::command]
fn project_read_file(path: String, state: State<'_, AppState>) -> Result<TextFile, String> {
    let root = root_path(&state)?;
    let relative = safe_relative(&path)?;
    let target = checked_target(&root, &relative, false)?;
    if !is_text_file_path(&target) { return Err("This file type is not in the native text preview allowlist.".into()); }
    let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
    if meta.len() > MAX_TEXT_FILE { return Err("File is larger than the 1 MB preview limit.".into()); }
    let content = fs::read_to_string(&target).map_err(|_| "File is not valid UTF-8 text; binary files are not sent to the model.".to_string())?;
    Ok(TextFile { path, size: meta.len(), content })
}
#[tauri::command]
fn project_search(query: String, state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() { return Err("Search query cannot be empty.".into()); }
    let root = root_path(&state)?;
    let mut tree = Vec::new(); walk_project(&root, &root, "", &mut tree, 0)?;
    let mut matches = Vec::new();
    for row in tree.into_iter().filter(|e| e.kind == "file" && is_text_extension(Path::new(&e.path))) {
        if matches.len() >= 100 { break; }
        let p = checked_target(&root, &safe_relative(&row.path)?, false)?;
        if row.size > MAX_TEXT_FILE { continue; }
        if let Ok(content) = fs::read_to_string(&p) {
            for (index, line) in content.lines().enumerate() {
                if line.to_lowercase().contains(&q) { matches.push(serde_json::json!({"path":row.path,"line":index+1,"text":line.chars().take(360).collect::<String>()})); if matches.len()>=100 { break; } }
            }
        }
    }
    Ok(matches)
}
#[tauri::command]
fn project_stage_write_file(
    path: String,
    content: String,
    create_only: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    if content.len() > 2_000_000 {
        return Err("Proposed file content exceeds the 2 MB safety limit.".into());
    }
    let root = root_path(&state)?.canonicalize().map_err(|error| error.to_string())?;
    let relative = safe_relative(&path)?;
    if !is_text_file_path(&relative) {
        return Err("Binary files cannot be staged as text. Choose a text/source/configuration file instead.".into());
    }
    let target = checked_target_readonly(&root, &relative)?;
    if create_only.unwrap_or(false) && target.exists() {
        return Err("A file already exists at this path. Use an edit operation to review a replacement.".into());
    }
    let (old_content, original_sha256) = if target.exists() {
        let metadata = fs::metadata(&target).map_err(|error| error.to_string())?;
        if metadata.len() > MAX_TEXT_FILE {
            return Err("The existing file is larger than the 1 MB review limit; it cannot be safely previewed.".into());
        }
        let bytes = fs::read(&target).map_err(|error| format!("Could not read the current file before staging: {error}"))?;
        let old_content = String::from_utf8(bytes.clone())
            .map_err(|_| "Binary files cannot be staged as text.".to_string())?;
        (old_content, Some(sha256_hex(&bytes)))
    } else {
        (String::new(), None)
    };
    let is_new_file = original_sha256.is_none();
    let content_sha256 = sha256_hex(content.as_bytes());
    let operation_id = Uuid::new_v4().to_string();
    let staged = StagedProjectChange {
        project_root: root,
        relative_path: relative,
        content: content.clone(),
        content_sha256: content_sha256.clone(),
        original_sha256: original_sha256.clone(),
    };
    let mut pending = state.pending_project_changes.lock()
        .map_err(|_| "Project approval state lock failed".to_string())?;
    if pending.len() >= 8 {
        return Err("Too many unreviewed project changes are pending. Approve or reject one before staging another.".into());
    }
    pending.insert(operation_id.clone(), staged);
    Ok(serde_json::json!({
        "operationId": operation_id,
        "path": path,
        "oldContent": old_content,
        "newContent": content,
        "sha256": content_sha256,
        "originalSha256": original_sha256,
        "isNewFile": is_new_file
    }))
}

#[tauri::command]
fn project_discard_staged_write(operation_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let mut pending = state.pending_project_changes.lock()
        .map_err(|_| "Project approval state lock failed".to_string())?;
    Ok(pending.remove(&operation_id).is_some())
}

#[tauri::command]
fn project_apply_staged_write(
    operation_id: String,
    approved_sha256: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    // Removing the proposal before applying prevents an operation ID from being replayed.
    let staged = state.pending_project_changes.lock()
        .map_err(|_| "Project approval state lock failed".to_string())?
        .remove(&operation_id)
        .ok_or("This project change is no longer pending. Stage it again for review.")?;
    if !approval_hash_matches(&approved_sha256, &staged.content, &staged.content_sha256) {
        return Err("Approval hash does not match the exact proposed file contents. No file was changed.".into());
    }
    let root = root_path(&state)?.canonicalize().map_err(|error| error.to_string())?;
    if root != staged.project_root {
        return Err("The active project changed after review. Reopen the original project and stage the change again.".into());
    }
    let target = checked_target_readonly(&root, &staged.relative_path)?;
    let current_hash = if target.exists() {
        let bytes = fs::read(&target).map_err(|error| format!("Could not recheck the current file: {error}"))?;
        Some(sha256_hex(&bytes))
    } else {
        None
    };
    if !original_file_hash_matches(current_hash.as_deref(), staged.original_sha256.as_deref()) {
        return Err("The original file changed after review. Titan refused to overwrite it; stage a fresh proposal.".into());
    }
    let backup = if target.exists() {
        Some(backup_file(&root, &target, "approved-edit")?)
    } else {
        None
    };
    let temp = target.with_extension(format!("titan-approved-{}", Uuid::new_v4()));
    {
        let mut file = fs::File::create(&temp).map_err(|error| error.to_string())?;
        file.write_all(staged.content.as_bytes()).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    if target.exists() {
        let displaced = target.with_extension(format!("titan-old-{}", Uuid::new_v4()));
        fs::rename(&target, &displaced).map_err(|error| {
            let _ = fs::remove_file(&temp);
            format!("Could not stage the original file for replacement: {error}")
        })?;
        if let Err(error) = fs::rename(&temp, &target) {
            let restore = fs::rename(&displaced, &target);
            let _ = fs::remove_file(&temp);
            return Err(match restore {
                Ok(()) => format!("Could not apply the approved change; the original was restored: {error}"),
                Err(restore_error) => format!("Apply failed ({error}) and rollback failed ({restore_error}); the backup remains in .titan-backups."),
            });
        }
        let _ = fs::remove_file(&displaced);
    } else {
        fs::rename(&temp, &target).map_err(|error| {
            let _ = fs::remove_file(&temp);
            error.to_string()
        })?;
    }
    Ok(serde_json::json!({
        "written": staged.relative_path.to_string_lossy(),
        "bytes": staged.content.len(),
        "sha256": staged.content_sha256,
        "backup": backup.map(|path| path.to_string_lossy().to_string())
    }))
}

#[tauri::command]
fn project_rename_file(from: String, to: String, state: State<'_, AppState>) -> Result<Value, String> {
    let root = root_path(&state)?; let src = checked_target(&root, &safe_relative(&from)?, false)?; let dst = checked_target(&root, &safe_relative(&to)?, true)?;
    if dst.exists() { return Err("Destination already exists; choose another filename.".into()); }
    let backup = backup_file(&root, &src, "rename")?;
    fs::rename(&src, &dst).map_err(|e| { let _=fs::copy(&backup,&src); e.to_string() })?;
    Ok(serde_json::json!({"renamedFrom":from,"renamedTo":to,"backup":backup.to_string_lossy()}))
}
#[tauri::command]
fn project_delete_file(path: String, state: State<'_, AppState>) -> Result<Value, String> {
    let root = root_path(&state)?; let target = checked_target(&root, &safe_relative(&path)?, false)?;
    let backup = backup_file(&root, &target, "delete")?;
    fs::remove_file(&target).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({"deleted":path,"backup":backup.to_string_lossy()}))
}
#[tauri::command]
fn project_list_backups(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let root = root_path(&state)?.canonicalize().map_err(|error| error.to_string())?;
    let backup_dir = root.join(".titan-backups");
    let metadata = match fs::symlink_metadata(&backup_dir) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("Could not inspect backup history: {error}")),
    };
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err("Titan backup history path is not a safe directory.".into());
    }
    let backup_root = backup_dir.canonicalize().map_err(|error| error.to_string())?;
    if !backup_root.starts_with(&root) {
        return Err("Titan backup history escapes the selected project.".into());
    }
    let mut output = Vec::new();
    let mut hashed_bytes = 0u64;
    for entry in fs::read_dir(&backup_root).map_err(|error| error.to_string())? {
        if output.len() >= MAX_BACKUP_ENTRIES { break; }
        let entry = match entry { Ok(value) => value, Err(_) => continue };
        let file_type = match entry.file_type() { Ok(value) => value, Err(_) => continue };
        if !file_type.is_dir() || file_type.is_symlink() { continue; }
        let session_name = entry.file_name().to_string_lossy().to_string();
        let (stamp, _label) = match session_name.split_once('-') { Some(value) => value, None => continue };
        let timestamp_ms = match stamp.parse::<u128>() { Ok(value) => value, Err(_) => continue };
        let session_root = match entry.path().canonicalize() { Ok(value) => value, Err(_) => continue };
        if !session_root.starts_with(&backup_root) { continue; }
        collect_backup_files(&backup_root, &session_root, &session_root, &session_name, timestamp_ms, &mut output, &mut hashed_bytes, 0)?;
    }
    output.sort_by(|left, right| {
        right.get("timestampMs").and_then(Value::as_u64)
            .cmp(&left.get("timestampMs").and_then(Value::as_u64))
    });
    Ok(output)
}

#[tauri::command]
fn project_restore_backup(
    backup_id: String,
    expected_sha256: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    if expected_sha256.len() != 64 || !expected_sha256.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("A valid SHA-256 value is required to restore a backup.".into());
    }
    let root = root_path(&state)?.canonicalize().map_err(|error| error.to_string())?;
    let backup_dir = root.join(".titan-backups");
    let backup_root = backup_dir.canonicalize().map_err(|error| format!("No Titan backup history is available: {error}"))?;
    if !backup_root.starts_with(&root) {
        return Err("Titan backup history escapes the selected project.".into());
    }
    let (_session_name, source_relative, _timestamp_ms) = backup_relative_parts(&backup_id)?;
    let backup_relative = safe_relative(&backup_id)?;
    let backup_path = checked_target_readonly(&backup_root, &backup_relative)?;
    if !backup_path.starts_with(&backup_root) {
        return Err("Backup file path escapes Titan backup history.".into());
    }
    let metadata = fs::metadata(&backup_path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_BACKUP_RESTORE_BYTES {
        return Err("This backup is larger than the 128 MB restore limit.".into());
    }
    let backup_handle = fs::File::open(&backup_path).map_err(|error| format!("Could not open backup for restore: {error}"))?;
    let mut bytes = Vec::new();
    backup_handle.take(MAX_BACKUP_RESTORE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read backup for restore: {error}"))?;
    if bytes.len() as u64 > MAX_BACKUP_RESTORE_BYTES {
        return Err("Backup exceeded the 128 MB restore limit while it was being read.".into());
    }
    let actual_sha256 = sha256_hex(&bytes);
    if !actual_sha256.eq_ignore_ascii_case(&expected_sha256) {
        return Err("Backup file changed after the history was loaded. Refresh the list before restoring.".into());
    }
    if source_relative.components().next().is_some_and(|component| component.as_os_str() == ".titan-backups") {
        return Err("Titan backup history itself cannot be overwritten by a restore operation.".into());
    }
    if let Some(parent) = source_relative.parent() {
        if !parent.as_os_str().is_empty() {
            checked_directory_target(&root, parent)?;
        }
    }
    let target = checked_target_readonly(&root, &source_relative)?;
    if target.is_dir() {
        return Err("Backup destination is a directory, not a file.".into());
    }
    let previous_backup = if target.exists() {
        Some(backup_file(&root, &target, "before-restore")?)
    } else {
        None
    };
    let temp = target.with_extension(format!("titan-restore-{}", Uuid::new_v4()));
    {
        let mut file = fs::File::create(&temp).map_err(|error| error.to_string())?;
        file.write_all(&bytes).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    if target.exists() {
        let displaced = target.with_extension(format!("titan-old-{}", Uuid::new_v4()));
        fs::rename(&target, &displaced).map_err(|error| {
            let _ = fs::remove_file(&temp);
            format!("Could not stage the current file for restore: {error}")
        })?;
        if let Err(error) = fs::rename(&temp, &target) {
            let restore = fs::rename(&displaced, &target);
            let _ = fs::remove_file(&temp);
            return Err(match restore {
                Ok(()) => format!("Restore failed; the current file was restored: {error}"),
                Err(restore_error) => format!("Restore failed ({error}) and rollback failed ({restore_error}); the previous version remains in .titan-backups."),
            });
        }
        let _ = fs::remove_file(&displaced);
    } else {
        fs::rename(&temp, &target).map_err(|error| {
            let _ = fs::remove_file(&temp);
            error.to_string()
        })?;
    }
    Ok(serde_json::json!({
        "restored": source_relative.to_string_lossy(),
        "bytes": bytes.len(),
        "sha256": actual_sha256,
        "previousBackup": previous_backup.map(|path| path.to_string_lossy().to_string())
    }))
}

#[tauri::command]
fn project_create_folder(path: String, state: State<'_, AppState>) -> Result<Value, String> {
    let root = root_path(&state)?;
    let relative = safe_relative(&path)?;
    let _created = checked_directory_target(&root, &relative)?;
    Ok(serde_json::json!({"createdFolder":path}))
}


fn validate_hf_repo_id(raw: &str) -> Result<(&str, &str), String> {
    let parts: Vec<&str> = raw.split('/').collect();
    if parts.len() != 2 || parts.iter().any(|part| {
        part.is_empty() || *part == "." || *part == ".." ||
        !part.chars().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    }) {
        return Err("Invalid Hugging Face model ID. Expected owner/model.".into());
    }
    Ok((parts[0], parts[1]))
}

fn validate_hf_gguf_path(raw: &str) -> Result<PathBuf, String> {
    let relative = safe_relative(raw)?;
    if !relative.to_string_lossy().to_ascii_lowercase().ends_with(".gguf") {
        return Err("Only GGUF files can be installed into Titan's local inference library.".into());
    }
    Ok(relative)
}

fn hf_resolve_url(repo_id: &str, filename: &str) -> Result<String, String> {
    let (owner, model) = validate_hf_repo_id(repo_id)?;
    let safe_file = validate_hf_gguf_path(filename)?;
    let mut url = reqwest::Url::parse("https://huggingface.co/").map_err(|error| error.to_string())?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| "Could not construct Hugging Face file URL")?;
        segments.push(owner).push(model).push("resolve").push("main");
        for component in safe_file.components() {
            if let Component::Normal(value) = component {
                let part = value.to_string_lossy();
                segments.push(part.as_ref());
            }
        }
    }
    Ok(url.to_string())
}

#[tauri::command]
async fn hf_search_models(query: String, limit: Option<u32>) -> Result<Vec<Value>, String> {
    let query = query.trim();
    if query.len() > 120 {
        return Err("Search text is limited to 120 characters.".into());
    }
    let limit = limit.unwrap_or(30).clamp(1, 60).to_string();
    let client = Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("TitanLLMStudio/3.1 (public Hugging Face model discovery)")
        .build().map_err(|error| error.to_string())?;
    let mut request = client.get("https://huggingface.co/api/models")
        .header("Accept", "application/json")
        .query(&[
            ("filter", "gguf"),
            ("sort", "downloads"),
            ("direction", "-1"),
            ("limit", limit.as_str()),
            ("full", "true"),
        ]);
    if !query.is_empty() {
        request = request.query(&[("search", query)]);
    }
    let response = request.send().await.map_err(|error| format!("Hugging Face search failed: {error}"))?;
    if response.status().as_u16() == 429 {
        return Err("Hugging Face is rate-limiting public searches. Wait a moment and try again.".into());
    }
    if response.status().is_client_error() {
        return Err(format!("Hugging Face rejected the public model search (HTTP {}).", response.status()));
    }
    if !response.status().is_success() {
        return Err(format!("Hugging Face is unavailable (HTTP {}).", response.status()));
    }
    let value: Value = response.json().await
        .map_err(|error| format!("Hugging Face returned invalid model metadata: {error}"))?;
    value.as_array().cloned()
        .ok_or_else(|| "Hugging Face returned an unexpected model list.".into())
}


#[tauri::command]
async fn hf_model_card(repo_id: String) -> Result<HuggingFaceModelCard, String> {
    let (owner, model) = validate_hf_repo_id(&repo_id)?;
    let url = format!("https://huggingface.co/{owner}/{model}/raw/main/README.md");
    let client = Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("TitanLLMStudio/3.1 (public Hugging Face model card reader)")
        .build().map_err(|error| error.to_string())?;
    let response = client.get(&url)
        .header("Accept", "text/markdown, text/plain;q=0.9, */*;q=0.1")
        .send().await
        .map_err(|error| format!("Could not read the public Hugging Face model card: {error}"))?;
    if response.status().as_u16() == 401 || response.status().as_u16() == 403 {
        return Err("This model card is private or gated. Titan can read public model cards without an API key but cannot bypass gated access.".into());
    }
    if response.status().as_u16() == 404 {
        return Err("This public repository does not expose README.md on its main branch.".into());
    }
    if response.status().as_u16() == 429 {
        return Err("Hugging Face is rate-limiting model card reads. Try again shortly.".into());
    }
    if !response.status().is_success() {
        return Err(format!("Hugging Face model card request failed (HTTP {}).", response.status()));
    }
    if response.content_length().is_some_and(|size| size > 512 * 1024) {
        return Err("This model card is larger than Titan's 512 KiB preview limit.".into());
    }
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    if bytes.len() > 512 * 1024 {
        return Err("This model card is larger than Titan's 512 KiB preview limit.".into());
    }
    let content = String::from_utf8(bytes.to_vec())
        .map_err(|_| "The model card is not valid UTF-8 text.".to_string())?;
    Ok(HuggingFaceModelCard {
        repo_id: format!("{owner}/{model}"),
        source_url: url,
        content,
    })
}

#[tauri::command]
async fn hf_model_files(repo_id: String) -> Result<Vec<Value>, String> {
    let (owner, model) = validate_hf_repo_id(&repo_id)?;
    let url = format!("https://huggingface.co/api/models/{owner}/{model}/tree/main");
    let client = Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("TitanLLMStudio/3.1 (public GGUF repository browser)")
        .build().map_err(|error| error.to_string())?;
    let response = client.get(url)
        .query(&[("recursive", "true"), ("expand", "true")])
        .header("Accept", "application/json")
        .send().await
        .map_err(|error| format!("Could not read public Hugging Face repository files: {error}"))?;
    if response.status().as_u16() == 401 || response.status().as_u16() == 403 {
        return Err("This Hugging Face repository is private or gated. Titan can browse public repositories without an API key, but cannot bypass gated access.".into());
    }
    if response.status().as_u16() == 429 {
        return Err("Hugging Face is rate-limiting file listings. Try again shortly.".into());
    }
    if !response.status().is_success() {
        return Err(format!("Hugging Face repository file listing failed (HTTP {}).", response.status()));
    }
    let value: Value = response.json().await
        .map_err(|error| format!("Invalid Hugging Face file metadata: {error}"))?;
    let rows = value.as_array().ok_or("Hugging Face returned an unexpected file list.")?;
    Ok(rows.iter().filter(|row| {
        row.get("type").and_then(Value::as_str).unwrap_or("file") == "file" &&
        row.get("path").and_then(Value::as_str)
            .map(|path| path.to_ascii_lowercase().ends_with(".gguf"))
            .unwrap_or(false)
    }).cloned().collect())
}

fn available_disk_bytes(path: &Path) -> Result<u64, String> {
    let target = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let disks = Disks::new_with_refreshed_list();
    disks.iter()
        .filter(|disk| target.starts_with(disk.mount_point()))
        .max_by_key(|disk| disk.mount_point().components().count())
        .map(|disk| disk.available_space())
        .ok_or_else(|| "Titan could not determine free space on the selected model volume.".to_string())
}

fn validate_download_space(models: &Path, expected_size_bytes: u64) -> Result<(), String> {
    const BASE_BUFFER: u64 = 512 * 1024 * 1024;
    if expected_size_bytes == 0 || expected_size_bytes > 80 * 1024 * 1024 * 1024 {
        return Err("The model file size is missing or exceeds Titan's 80 GiB limit.".into());
    }
    let buffer = BASE_BUFFER.max(expected_size_bytes / 20);
    let required = expected_size_bytes.saturating_add(buffer);
    let available = available_disk_bytes(models)?;
    if available < required {
        return Err(format!(
            "Not enough free disk space. Model: {} bytes; safety buffer: {} bytes; available: {} bytes.",
            expected_size_bytes, buffer, available
        ));
    }
    Ok(())
}


fn download_metadata_path(models: &Path, id: &str) -> Result<PathBuf, String> {
    Uuid::parse_str(id).map_err(|_| "Invalid model download ID.".to_string())?;
    Ok(models.join(format!(".hf-{id}.json")))
}

fn persist_download_metadata(models: &Path, info: &DownloadInfo) -> Result<(), String> {
    let destination = download_metadata_path(models, &info.id)?;
    let temporary = destination.with_extension("json.tmp");
    let encoded = serde_json::to_vec_pretty(info).map_err(|error| error.to_string())?;
    fs::write(&temporary, encoded).map_err(|error| format!("Could not persist model download state: {error}"))?;
    fs::rename(&temporary, &destination).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("Could not save model download state: {error}")
    })
}

fn update_download_record(
    store: &Arc<Mutex<HashMap<String, DownloadInfo>>>,
    id: &str,
    update: impl FnOnce(&mut DownloadInfo),
) {
    if let Ok(mut records) = store.lock() {
        if let Some(record) = records.get_mut(id) {
            update(record);
        }
    }
}

fn content_range_total(value: Option<&reqwest::header::HeaderValue>) -> Option<u64> {
    value?.to_str().ok()?.rsplit('/').next()?.parse::<u64>().ok()
}

fn verify_gguf_magic(path: &Path) -> Result<(), String> {
    let mut file = fs::File::open(path)
        .map_err(|error| format!("Could not validate downloaded model: {error}"))?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic)
        .map_err(|_| "Downloaded file is incomplete and has no valid GGUF header.".to_string())?;
    if &magic != b"GGUF" {
        return Err("Downloaded file does not contain a GGUF header. It may be an HTML error page or an unsupported file.".into());
    }
    Ok(())
}

fn start_hf_download_worker(
    id: String,
    repo_id: String,
    filename: String,
    local_name: String,
    temporary_path: PathBuf,
    final_path: PathBuf,
    downloads: Arc<Mutex<HashMap<String, DownloadInfo>>>,
    control: DownloadControl,
    expected_size_bytes: Option<u64>,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    let worker_downloads = downloads.clone();
    let worker_control = control.clone();
    let metadata_path = temporary_path.with_extension("json");
    thread::Builder::new().name("titan-huggingface-download".into()).spawn(move || {
        worker_control.active.store(true, Ordering::SeqCst);
        update_download_record(&worker_downloads, &id, |record| {
            record.status = "downloading".into();
            record.error = None;
        });
        let result: Result<(), String> = (|| {
            let existing = fs::metadata(&temporary_path).map(|metadata| metadata.len()).unwrap_or(0);
            let client = BlockingClient::builder()
                .user_agent("TitanLLMStudio/3.1 (public GGUF model downloader)")
                .connect_timeout(Duration::from_secs(25))
                .timeout(Duration::from_secs(3600))
                .build().map_err(|error| format!("Could not initialize secure downloader: {error}"))?;
            let url = hf_resolve_url(&repo_id, &filename)?;
            let mut request = client.get(url);
            if existing > 0 {
                request = request.header("Range", format!("bytes={existing}-"));
            }
            let mut response = request.send()
                .map_err(|error| format!("Model download request failed: {error}"))?;
            let status = response.status();
            if status.as_u16() == 401 || status.as_u16() == 403 {
                return Err("Hugging Face denied this file. It may be gated or require accepting a license. Titan does not bypass access restrictions.".into());
            }
            if status.as_u16() == 429 {
                return Err("Hugging Face is rate-limiting this download. Retry later.".into());
            }
            if !status.is_success() {
                return Err(format!("Hugging Face download failed (HTTP {status})."));
            }
            let resumed = existing > 0 && status.as_u16() == 206;
            let mut downloaded = if resumed { existing } else { 0 };
            let total = if resumed {
                content_range_total(response.headers().get(reqwest::header::CONTENT_RANGE))
                    .or(expected_size_bytes)
            } else {
                response.content_length().or(expected_size_bytes)
            };
            if let (Some(expected), Some(actual)) = (expected_size_bytes, total) {
                if expected != actual {
                    return Err(format!("Hugging Face metadata says {expected} bytes, but the server reports {actual} bytes. Refusing to install a mismatched model."));
                }
            }
            let mut options = fs::OpenOptions::new();
            options.create(true).write(true);
            if resumed {
                options.append(true);
            } else {
                options.truncate(true);
            }
            let mut file = options.open(&temporary_path)
                .map_err(|error| format!("Could not open temporary model file: {error}"))?;
            let mut hasher = Sha256::new();
            if resumed {
                let mut partial = fs::File::open(&temporary_path)
                    .map_err(|error| format!("Could not read partial model for checksum: {error}"))?;
                let mut checksum_buffer = vec![0u8; 1024 * 1024];
                loop {
                    let count = partial.read(&mut checksum_buffer)
                        .map_err(|error| format!("Could not hash partial model: {error}"))?;
                    if count == 0 { break; }
                    hasher.update(&checksum_buffer[..count]);
                }
            }
            let mut last_sample = Instant::now();
            let mut last_bytes = downloaded;
            let mut buffer = vec![0u8; 1024 * 1024];
            loop {
                if worker_control.cancelled.load(Ordering::SeqCst) {
                    break;
                }
                if worker_control.paused.load(Ordering::SeqCst) {
                    update_download_record(&worker_downloads, &id, |record| {
                        record.status = "paused".into();
                        record.downloaded_bytes = downloaded;
                    });
                    thread::sleep(Duration::from_millis(180));
                    continue;
                }
                let count = response.read(&mut buffer)
                    .map_err(|error| format!("Network stream interrupted: {error}"))?;
                if count == 0 {
                    break;
                }
                file.write_all(&buffer[..count])
                    .map_err(|error| format!("Could not write model data to disk: {error}"))?;
                hasher.update(&buffer[..count]);
                downloaded = downloaded.saturating_add(count as u64);
                if last_sample.elapsed() >= Duration::from_millis(500) {
                    let elapsed = last_sample.elapsed().as_secs_f64();
                    let speed = if elapsed > 0.0 {
                        (downloaded.saturating_sub(last_bytes) as f64 / elapsed) as u64
                    } else {
                        0
                    };
                    update_download_record(&worker_downloads, &id, |record| {
                        record.downloaded_bytes = downloaded;
                        record.total_bytes = total;
                        record.speed_bytes_per_sec = Some(speed);
                        record.status = "downloading".into();
                    });
                    last_sample = Instant::now();
                    last_bytes = downloaded;
                }
            }
            file.sync_all().map_err(|error| format!("Could not flush model file: {error}"))?;
            drop(file);
            if worker_control.cancelled.load(Ordering::SeqCst) {
                let _ = fs::remove_file(&temporary_path);
                update_download_record(&worker_downloads, &id, |record| {
                    record.status = "cancelled".into();
                    record.speed_bytes_per_sec = None;
                });
                let _ = fs::remove_file(&metadata_path);
                return Ok(());
            }
            if worker_control.paused.load(Ordering::SeqCst) {
                update_download_record(&worker_downloads, &id, |record| {
                    record.status = "paused".into();
                    record.downloaded_bytes = downloaded;
                    record.speed_bytes_per_sec = None;
                });
                return Ok(());
            }
            if let Some(expected) = expected_size_bytes.or(total) {
                if downloaded != expected {
                    return Err(format!("Downloaded size mismatch: received {downloaded} of {expected} bytes. The partial file is retained so you can resume."));
                }
            }
            if let Err(error) = verify_gguf_magic(&temporary_path) {
                let _ = fs::remove_file(&temporary_path);
                update_download_record(&worker_downloads, &id, |record| record.downloaded_bytes = 0);
                return Err(format!("{error} The invalid partial file was removed; Resume will restart the download."));
            }
            if let Some(expected) = expected_sha256.as_ref() {
                let actual = format!("{:x}", hasher.finalize());
                if !actual.eq_ignore_ascii_case(expected) {
                    let _ = fs::remove_file(&temporary_path);
                    update_download_record(&worker_downloads, &id, |record| record.downloaded_bytes = 0);
                    return Err(format!("SHA-256 mismatch for downloaded model. Expected {expected}, received {actual}. The invalid partial file was removed; Resume will restart the download."));
                }
            }
            if final_path.exists() {
                return Err("A model with this local filename is already installed.".into());
            }
            fs::rename(&temporary_path, &final_path)
                .map_err(|error| format!("Could not add the model to Titan Library: {error}"))?;
            update_download_record(&worker_downloads, &id, |record| {
                record.status = "completed".into();
                record.downloaded_bytes = downloaded;
                record.total_bytes = total.or(Some(downloaded));
                record.speed_bytes_per_sec = Some(0);
                record.integrity_status = if record.expected_sha256.is_some() { "verified-sha256".into() } else { "gguf-header-only".into() };
                record.error = None;
            });
            let _ = fs::remove_file(&metadata_path);
            let _ = local_name;
            Ok(())
        })();
        if let Err(error) = result {
            if worker_control.cancelled.load(Ordering::SeqCst) {
                let _ = fs::remove_file(&temporary_path);
                let _ = fs::remove_file(&metadata_path);
                update_download_record(&worker_downloads, &id, |record| {
                    record.status = "cancelled".into();
                    record.error = None;
                });
            } else {
                update_download_record(&worker_downloads, &id, |record| {
                    record.status = "failed".into();
                    record.error = Some(error);
                    record.speed_bytes_per_sec = None;
                });
            }
        }
        worker_control.active.store(false, Ordering::SeqCst);
    }).map_err(|error| format!("Could not start model download worker: {error}"))?;
    Ok(())
}

#[tauri::command]
fn download_hf_model_file(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    filename: String,
    expected_size_bytes: Option<u64>,
    expected_sha256: Option<String>,
) -> Result<DownloadInfo, String> {
    let _ = hf_resolve_url(&repo_id, &filename)?;
    let expected_size_bytes = expected_size_bytes.filter(|value| *value > 0);
    let models = models_dir(&app)?;
    let expected_size = expected_size_bytes.ok_or("Hugging Face did not provide a file size. Titan cannot safely verify disk capacity for this download.")?;
    validate_download_space(&models, expected_size)?;
    let expected_sha256 = expected_sha256.filter(|value| !value.trim().is_empty());
    if let Some(hash) = expected_sha256.as_ref() {
        if hash.len() != 64 || !hash.chars().all(|character| character.is_ascii_hexdigit()) {
            return Err("The repository supplied an invalid SHA-256 value; refusing to start an unverifiable download.".into());
        }
    }
    let repo_prefix = repo_id.replace('/', "--");
    let relative = validate_hf_gguf_path(&filename)?;
    let relative_name = relative.to_string_lossy().replace('/', "--").replace('\\', "--");
    let local_name = format!("{repo_prefix}--{relative_name}");
    let final_path = models.join(&local_name);
    if final_path.exists() {
        return Err("This model file is already installed in Titan Library.".into());
    }
    let id = Uuid::new_v4().to_string();
    let temporary_path = models.join(format!(".hf-{id}.part"));
    let info = DownloadInfo {
        id: id.clone(),
        repo_id: repo_id.clone(),
        filename: filename.clone(),
        local_name: local_name.clone(),
        status: "queued".into(),
        downloaded_bytes: 0,
        total_bytes: expected_size_bytes,
        speed_bytes_per_sec: None,
        expected_size_bytes,
        expected_sha256: expected_sha256.clone(),
        integrity_status: "pending".into(),
        error: None,
    };
    let downloads = state.downloads.clone();
    let active_count = state.downloads.lock().map_err(|_| "Download manager lock failed".to_string())?
        .values().filter(|item| item.status == "queued" || item.status == "downloading").count();
    if active_count >= 3 {
        return Err("Titan allows up to three simultaneous model downloads. Wait for one to finish or pause it.".into());
    }
    persist_download_metadata(&models, &info)?;
    let control = DownloadControl::new();
    state.download_controls.lock().map_err(|_| "Download control lock failed".to_string())?
        .insert(id.clone(), control.clone());
    state.downloads.lock().map_err(|_| "Download manager lock failed".to_string())?
        .insert(id.clone(), info.clone());
    start_hf_download_worker(
        id, repo_id, filename, local_name, temporary_path, final_path, downloads, control, expected_size_bytes, expected_sha256
    )?;
    Ok(info)
}

#[tauri::command]
fn list_hf_downloads(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<DownloadInfo>, String> {
    let models = models_dir(&app)?;
    let mut downloads = state.downloads.lock()
        .map_err(|_| "Download manager lock failed".to_string())?;
    if let Ok(entries) = fs::read_dir(&models) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with(".hf-") || !name.ends_with(".json") { continue; }
            let record: DownloadInfo = match fs::read(entry.path()).ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok()) {
                    Some(value) => value,
                    None => { let _ = fs::remove_file(entry.path()); continue; }
                };
            if Uuid::parse_str(&record.id).is_err() { let _ = fs::remove_file(entry.path()); continue; }
            if downloads.contains_key(&record.id) { continue; }
            let partial = models.join(format!(".hf-{}.part", record.id));
            let partial_size = fs::metadata(&partial).map(|metadata| metadata.len()).unwrap_or(0);
            let mut recovered = record;
            recovered.downloaded_bytes = partial_size;
            recovered.speed_bytes_per_sec = None;
            recovered.status = "paused".into();
            recovered.error = Some("Recovered after Titan restarted. Resume to continue this download.".into());
            downloads.insert(recovered.id.clone(), recovered);
        }
    }
    let mut rows = downloads.values().cloned().collect::<Vec<_>>();
    rows.sort_by(|left, right| left.id.cmp(&right.id));
    Ok(rows)
}

#[tauri::command]
fn pause_hf_download(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let controls = state.download_controls.lock()
        .map_err(|_| "Download control lock failed".to_string())?;
    let control = controls.get(&id).ok_or("Download session not found.")?;
    if !control.active.load(Ordering::SeqCst) {
        return Err("This download is not currently active.".into());
    }
    control.paused.store(true, Ordering::SeqCst);
    update_download_record(&state.downloads, &id, |record| record.status = "paused".into());
    Ok(())
}

#[tauri::command]
fn resume_hf_download(app: AppHandle, id: String, state: State<'_, AppState>) -> Result<(), String> {
    let mut controls = state.download_controls.lock()
        .map_err(|_| "Download control lock failed".to_string())?;
    let job = state.downloads.lock()
        .map_err(|_| "Download manager lock failed".to_string())?
        .get(&id).cloned().ok_or("Download session not found.")?;
    if let Some(control) = controls.get(&id) {
        if control.active.load(Ordering::SeqCst) {
            control.paused.store(false, Ordering::SeqCst);
            update_download_record(&state.downloads, &id, |record| record.status = "downloading".into());
            return Ok(());
        }
    }
    if job.status != "failed" && job.status != "paused" {
        return Err("Only paused or failed downloads can be resumed.".into());
    }
    let active_count = state.downloads.lock().map_err(|_| "Download manager lock failed".to_string())?
        .values().filter(|item| item.status == "queued" || item.status == "downloading").count();
    if active_count >= 3 {
        return Err("Titan allows up to three simultaneous model downloads. Wait for one to finish or pause it.".into());
    }
    let models = models_dir(&app)?;
    if let Some(expected) = job.expected_size_bytes { validate_download_space(&models, expected.saturating_sub(job.downloaded_bytes))?; }
    let _relative = validate_hf_gguf_path(&job.filename)?;
    let temporary_path = models.join(format!(".hf-{id}.part"));
    let final_path = models.join(&job.local_name);
    let control = DownloadControl::new();
    controls.insert(id.clone(), control.clone());
    update_download_record(&state.downloads, &id, |record| {
        record.status = "queued".into();
        record.error = None;
    });
    start_hf_download_worker(
        id, job.repo_id, job.filename, job.local_name, temporary_path, final_path,
        state.downloads.clone(), control, job.expected_size_bytes, job.expected_sha256
    )
}

#[tauri::command]
fn cancel_hf_download(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let controls = state.download_controls.lock()
        .map_err(|_| "Download control lock failed".to_string())?;
    if let Some(control) = controls.get(&id) {
        control.cancelled.store(true, Ordering::SeqCst);
        if !control.active.load(Ordering::SeqCst) {
            let models = models_dir(&app)?;
            let _ = fs::remove_file(models.join(format!(".hf-{id}.part")));
            let _ = download_metadata_path(&models, &id).and_then(|path| fs::remove_file(path).map_err(|error| error.to_string()));
            update_download_record(&state.downloads, &id, |record| {
                record.status = "cancelled".into();
                record.error = None;
            });
        }
        return Ok(());
    }
    Err("Download session not found.".into())
}

#[tauri::command]
fn delete_local_model(app: AppHandle, file_name: String) -> Result<(), String> {
    if file_name.contains('/') || file_name.contains('\\') ||
        !file_name.to_ascii_lowercase().ends_with(".gguf")
    {
        return Err("Choose a GGUF model from Titan's installed model list.".into());
    }
    let path = models_dir(&app)?.join(file_name);
    if !path.is_file() {
        return Err("Installed model file was not found.".into());
    }
    fs::remove_file(path).map_err(|error| format!("Could not delete model: {error}"))
}


fn model_search_folders_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join("model-search-folders.json"))
}

fn load_model_search_folders(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    let path = model_search_folders_file(app)?;
    if !path.is_file() { return Ok(Vec::new()); }
    let bytes = fs::read(path).map_err(|error| format!("Could not read model search folders: {error}"))?;
    let saved: Vec<String> = serde_json::from_slice(&bytes).unwrap_or_default();
    let mut folders = Vec::new();
    for value in saved {
        if let Ok(canonical) = PathBuf::from(value).canonicalize() {
            if canonical.is_dir() && !folders.contains(&canonical) && folders.len() < 12 {
                folders.push(canonical);
            }
        }
    }
    Ok(folders)
}

fn save_model_search_folders(app: &AppHandle, folders: &[PathBuf]) -> Result<(), String> {
    let path = model_search_folders_file(app)?;
    let temporary = path.with_extension("json.tmp");
    let values = folders.iter().map(|folder| folder.to_string_lossy().to_string()).collect::<Vec<_>>();
    let encoded = serde_json::to_vec_pretty(&values).map_err(|error| error.to_string())?;
    fs::write(&temporary, encoded).map_err(|error| format!("Could not save model search folders: {error}"))?;
    let backup = path.with_extension("json.previous");
    if backup.exists() { fs::remove_file(&backup).map_err(|error| format!("Could not clean previous model folder settings: {error}"))?; }
    let had_previous = path.exists();
    if had_previous {
        fs::rename(&path, &backup).map_err(|error| format!("Could not prepare model folder settings update: {error}"))?;
    }
    match fs::rename(&temporary, &path) {
        Ok(()) => {
            if had_previous { let _ = fs::remove_file(&backup); }
            Ok(())
        }
        Err(error) => {
            if had_previous { let _ = fs::rename(&backup, &path); }
            let _ = fs::remove_file(&temporary);
            Err(format!("Could not update model search folders: {error}"))
        }
    }
}

fn add_local_model_result(
    path: &Path,
    source: &str,
    importable: bool,
    reason: Option<String>,
    seen: &mut HashSet<PathBuf>,
    output: &mut Vec<LocalModelDiscovery>,
) {
    if output.len() >= 300 { return; }
    let canonical = match path.canonicalize() { Ok(value) => value, Err(_) => return };
    if !seen.insert(canonical.clone()) { return; }
    let metadata = match fs::metadata(&canonical) { Ok(value) => value, Err(_) => return };
    if !metadata.is_file() || metadata.len() < 1024 * 1024 || metadata.len() > 80 * 1024 * 1024 * 1024 { return; }
    if verify_gguf_magic(&canonical).is_err() { return; }
    let display_name = canonical.file_name().and_then(|value| value.to_str())
        .unwrap_or("Local GGUF model").trim_end_matches(".gguf").to_string();
    output.push(LocalModelDiscovery {
        id: Uuid::new_v4().to_string(),
        display_name,
        size_bytes: metadata.len(),
        source: source.to_string(),
        path: canonical.to_string_lossy().to_string(),
        importable,
        reason,
    });
}

fn scan_gguf_directory(
    root: &Path,
    folder: &Path,
    source: &str,
    depth: usize,
    visited: &mut usize,
    seen: &mut HashSet<PathBuf>,
    output: &mut Vec<LocalModelDiscovery>,
) {
    if depth > 8 || *visited >= 5000 || output.len() >= 300 { return; }
    let entries = match fs::read_dir(folder) { Ok(value) => value, Err(_) => return };
    for entry in entries.flatten() {
        *visited += 1;
        if *visited >= 5000 || output.len() >= 300 { break; }
        let path = entry.path();
        let file_type = match entry.file_type() { Ok(value) => value, Err(_) => continue };
        if file_type.is_symlink() {
            let target = match path.canonicalize() { Ok(value) => value, Err(_) => continue };
            if !target.starts_with(root) || !target.is_file() { continue; }
            if path.extension().and_then(|value| value.to_str()).map(|value| value.eq_ignore_ascii_case("gguf")).unwrap_or(false) {
                let previous_len = output.len();
                add_local_model_result(&target, source, true, None, seen, output);
                if output.len() > previous_len {
                    if let Some(model) = output.last_mut() {
                        model.display_name = path.file_name().and_then(|value| value.to_str())
                            .unwrap_or("Cached GGUF model").trim_end_matches(".gguf").to_string();
                    }
                }
            }
            continue;
        }
        if file_type.is_dir() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if matches!(name.as_str(), "node_modules" | "target" | "build" | "dist" | ".git" | ".venv" | "venv" | "__pycache__" | "coverage") {
                continue;
            }
            scan_gguf_directory(root, &path, source, depth + 1, visited, seen, output);
        } else if file_type.is_file() && path.extension().and_then(|value| value.to_str())
            .map(|value| value.eq_ignore_ascii_case("gguf")).unwrap_or(false) {
            add_local_model_result(&path, source, true, None, seen, output);
        }
    }
}

fn scan_ollama_manifests(
    manifests: &Path,
    folder: &Path,
    blobs: &Path,
    depth: usize,
    visited: &mut usize,
    seen: &mut HashSet<PathBuf>,
    output: &mut Vec<LocalModelDiscovery>,
) {
    if depth > 8 || *visited >= 2000 || output.len() >= 300 { return; }
    let entries = match fs::read_dir(folder) { Ok(value) => value, Err(_) => return };
    for entry in entries.flatten() {
        *visited += 1;
        if *visited >= 2000 || output.len() >= 300 { break; }
        let path = entry.path();
        let file_type = match entry.file_type() { Ok(value) => value, Err(_) => continue };
        if file_type.is_symlink() { continue; }
        if file_type.is_dir() {
            scan_ollama_manifests(manifests, &path, blobs, depth + 1, visited, seen, output);
            continue;
        }
        if !file_type.is_file() { continue; }
        let manifest_value: Value = match fs::metadata(&path) {
            Ok(metadata) if metadata.len() <= 2 * 1024 * 1024 => match fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()) {
                Some(value) => value,
                None => continue,
            },
            _ => continue,
        };
        let layers = match manifest_value.get("layers").and_then(Value::as_array) {
            Some(value) => value,
            None => continue,
        };
        let has_adapter = layers.iter().any(|layer| {
            layer.get("mediaType").and_then(Value::as_str)
                .map(|value| value.contains("image.adapter")).unwrap_or(false)
        });
        for layer in layers.iter().filter(|layer| {
            layer.get("mediaType").and_then(Value::as_str)
                .map(|value| value.starts_with("application/vnd.ollama.image.model"))
                .unwrap_or(false)
        }) {
            let digest = match layer.get("digest").and_then(Value::as_str).and_then(|value| value.strip_prefix("sha256:")) {
                Some(value) if value.len() == 64 && value.chars().all(|character| character.is_ascii_hexdigit()) => value,
                _ => continue,
            };
            let blob = blobs.join(format!("sha256-{digest}"));
            if !blob.is_file() { continue; }
            let manifest_name = path.strip_prefix(manifests).unwrap_or(&path).to_string_lossy().to_string();
            let label = manifest_name.strip_prefix("registry.ollama.ai/").unwrap_or(&manifest_name)
                .replace("/latest", ":latest").replace('/', "-");
            let previous_len = output.len();
            add_local_model_result(
                &blob,
                &format!("Ollama · {label}"),
                !has_adapter,
                if has_adapter { Some("This Ollama model includes a separate adapter layer. Titan can only import the base GGUF weights, not the complete adapter configuration.".into()) } else { None },
                seen,
                output,
            );
            if output.len() > previous_len {
                if let Some(model) = output.last_mut() {
                    model.display_name = label.clone();
                }
            }
        }
    }
}

#[tauri::command]
fn list_model_search_folders(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(load_model_search_folders(&app)?.iter().map(|folder| folder.to_string_lossy().to_string()).collect())
}

#[tauri::command]
fn add_model_search_folder(app: AppHandle) -> Result<Vec<String>, String> {
    #[cfg(target_os = "android")]
    { let _ = app; return Err("Adding model search folders is not supported on Android in this build.".into()); }
    #[cfg(not(target_os = "android"))]
    {
        let picked = app.dialog().file().blocking_pick_folder().ok_or_else(|| "Folder selection cancelled.".to_string())?;
        let path = picked.into_path().map_err(|error| error.to_string())?.canonicalize().map_err(|error| error.to_string())?;
        if !path.is_dir() { return Err("The selected model search path is not a folder.".into()); }
        let is_filesystem_root = path.file_name().is_none();
        let is_home_root = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))
            .and_then(|home| PathBuf::from(home).canonicalize().ok())
            .map(|home| home == path).unwrap_or(false);
        if is_filesystem_root || is_home_root {
            return Err("Choose a model-specific folder, not an entire drive or your whole home directory. Titan does not scan the whole disk.".into());
        }
        let mut folders = load_model_search_folders(&app)?;
        if !folders.contains(&path) {
            if folders.len() >= 12 { return Err("Titan supports up to 12 additional local model search folders.".into()); }
            folders.push(path);
            save_model_search_folders(&app, &folders)?;
        }
        Ok(folders.iter().map(|folder| folder.to_string_lossy().to_string()).collect())
    }
}

#[tauri::command]
fn remove_model_search_folder(app: AppHandle, path: String) -> Result<Vec<String>, String> {
    let target = PathBuf::from(path).canonicalize().map_err(|error| error.to_string())?;
    let mut folders = load_model_search_folders(&app)?;
    folders.retain(|folder| folder != &target);
    save_model_search_folders(&app, &folders)?;
    Ok(folders.iter().map(|folder| folder.to_string_lossy().to_string()).collect())
}

#[tauri::command]
fn scan_local_models(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<LocalModelDiscovery>, String> {
    let mut roots: Vec<(PathBuf, String)> = Vec::new();
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from);
    if let Some(home) = home {
        for (relative, label) in [
            (".lmstudio/models", "LM Studio"),
            (".cache/lm-studio/models", "LM Studio"),
            (".cache/huggingface/hub", "Hugging Face cache"),
        ] {
            let path = home.join(relative);
            if path.is_dir() { roots.push((path, label.to_string())); }
        }
        let ollama_manifests = home.join(".ollama/models/manifests");
        if ollama_manifests.is_dir() {
            roots.push((ollama_manifests, "Ollama".into()));
        }
    }
    for folder in load_model_search_folders(&app)? {
        roots.push((folder, "Selected folder".into()));
    }

    let mut discovered = Vec::new();
    let mut seen = HashSet::new();
    for (root, source) in roots.iter().filter(|(root, _)| root.is_dir()) {
        if source == "Ollama" {
            if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from) {
                let blobs = home.join(".ollama/models/blobs");
                if blobs.is_dir() {
                    let mut visited = 0;
                    scan_ollama_manifests(root, root, &blobs, 0, &mut visited, &mut seen, &mut discovered);
                }
            }
        } else if let Ok(canonical) = root.canonicalize() {
            let mut visited = 0;
            scan_gguf_directory(&canonical, &canonical, source, 0, &mut visited, &mut seen, &mut discovered);
        }
    }
    let mut registry = state.local_discovered_models.lock().map_err(|_| "Local model scan lock failed".to_string())?;
    registry.clear();
    for model in &discovered { registry.insert(model.id.clone(), model.clone()); }
    Ok(discovered)
}


fn safe_model_filename(name: &str, id: &str) -> String {
    let clean = name.trim_end_matches(".gguf").chars()
        .map(|character| if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.') { character } else { '-' })
        .take(72).collect::<String>()
        .trim_matches(|character| character == '-' || character == '.').to_string();
    let base = if clean.is_empty() { "local-model".into() } else { clean };
    let suffix = id.chars().take(8).collect::<String>();
    format!("{base}-{suffix}.gguf")
}

#[tauri::command]
fn import_discovered_model(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<ModelInfo, String> {
    let discovery = state.local_discovered_models.lock()
        .map_err(|_| "Local model scan lock failed".to_string())?
        .get(&id).cloned().ok_or("Local model discovery result is no longer available. Scan local model folders again.")?;
    if !discovery.importable {
        return Err(discovery.reason.unwrap_or_else(|| "This local model is not a standalone GGUF model.".into()));
    }
    let source = PathBuf::from(&discovery.path).canonicalize()
        .map_err(|error| format!("The discovered model is no longer available: {error}"))?;
    let metadata = fs::metadata(&source).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() != discovery.size_bytes || verify_gguf_magic(&source).is_err() {
        return Err("The discovered GGUF file changed or is no longer valid. Scan again before importing.".into());
    }
    let models = models_dir(&app)?;
    validate_download_space(&models, metadata.len())?;
    let mut file_name = safe_model_filename(&discovery.display_name, &discovery.id);
    let mut final_path = models.join(&file_name);
    if final_path.exists() {
        file_name = format!("imported-{}", safe_model_filename(&discovery.display_name, &Uuid::new_v4().to_string()));
        final_path = models.join(&file_name);
    }
    let temporary = models.join(format!(".local-{}.part", Uuid::new_v4()));
    if let Err(error) = fs::copy(&source, &temporary) {
        let _ = fs::remove_file(&temporary);
        return Err(format!("Could not copy discovered model into Titan: {error}"));
    }
    let copied_size = fs::metadata(&temporary).map_err(|error| error.to_string())?.len();
    if copied_size != metadata.len() || verify_gguf_magic(&temporary).is_err() {
        let _ = fs::remove_file(&temporary);
        return Err("The local model changed during import. Titan discarded the incomplete copy.".into());
    }
    fs::rename(&temporary, &final_path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("Could not finish importing the local model: {error}")
    })?;
    Ok(ModelInfo {
        display_name: file_name.trim_end_matches(".gguf").to_string(),
        file_name,
        size_bytes: copied_size,
    })
}

#[tauri::command]
fn list_models(app: AppHandle) -> Result<Vec<ModelInfo>, String> {
    let root = models_dir(&app)?; let mut models = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path(); if path.extension().and_then(|x|x.to_str()).map(|x|x.eq_ignore_ascii_case("gguf")).unwrap_or(false) {
            let meta = entry.metadata().map_err(|e| e.to_string())?; let file_name = entry.file_name().to_string_lossy().to_string();
            models.push(ModelInfo { display_name: file_name.trim_end_matches(".gguf").to_string(), file_name, size_bytes: meta.len() });
        }
    }
    models.sort_by(|a,b| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase())); Ok(models)
}
#[tauri::command]
fn begin_model_import(source_path: String, expected_bytes: u64, app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    if expected_bytes < 1024 * 1024 || expected_bytes > 80 * 1024 * 1024 * 1024 { return Err("Model file size is outside the supported 1 MiB–80 GiB range.".into()); }
    let name = app.path().file_name(&source_path).or_else(|| Path::new(&source_path).file_name().map(|v|v.to_string_lossy().to_string()))
        .ok_or("Could not determine the selected model filename")?;
    if !name.to_lowercase().ends_with(".gguf") || name.contains('/') || name.contains('\\') { return Err("Select a GGUF model file.".into()); }
    let final_path = models_dir(&app)?.join(&name);
    if final_path.exists() { return Err("A model with that filename already exists in Titan Library.".into()); }
    let id = Uuid::new_v4().to_string();
    let temporary_path = models_dir(&app)?.join(format!(".import-{id}.part"));
    let file = fs::OpenOptions::new().write(true).create_new(true).open(&temporary_path).map_err(|e| e.to_string())?;
    let mut lock = state.model_transfer.lock().map_err(|_| "Model import lock failed".to_string())?;
    if lock.is_some() { let _=fs::remove_file(&temporary_path); return Err("Another model import is already running.".into()); }
    *lock = Some(ModelTransfer { id: id.clone(), name, temporary_path, final_path, file, expected_bytes, written_bytes: 0 });
    Ok(serde_json::json!({"transferId":id,"expectedBytes":expected_bytes}))
}

#[tauri::command]
fn append_model_import_chunk(transfer_id: String, offset: u64, data: Vec<u8>, state: State<'_, AppState>) -> Result<Value, String> {
    if data.is_empty() || data.len() > 2 * 1024 * 1024 { return Err("Import chunks must contain 1 byte to 2 MiB.".into()); }
    let mut lock = state.model_transfer.lock().map_err(|_| "Model import lock failed".to_string())?;
    let transfer = lock.as_mut().ok_or("No model import is active.")?;
    if transfer.id != transfer_id { return Err("Model import session mismatch.".into()); }
    if offset != transfer.written_bytes { return Err("Model import chunk is out of order; transfer stopped safely.".into()); }
    let next = transfer.written_bytes.saturating_add(data.len() as u64);
    if next > transfer.expected_bytes { return Err("Model import exceeded the selected file size.".into()); }
    transfer.file.write_all(&data).map_err(|e| format!("Model storage write failed: {e}"))?;
    transfer.written_bytes = next;
    Ok(serde_json::json!({"writtenBytes":next,"expectedBytes":transfer.expected_bytes}))
}

#[tauri::command]
fn finish_model_import(transfer_id: String, state: State<'_, AppState>) -> Result<ModelInfo, String> {
    let mut lock = state.model_transfer.lock().map_err(|_| "Model import lock failed".to_string())?;
    let transfer = lock.take().ok_or("No model import is active.")?;
    if transfer.id != transfer_id { *lock = Some(transfer); return Err("Model import session mismatch.".into()); }
    if transfer.written_bytes != transfer.expected_bytes {
        let expected = transfer.expected_bytes;
        let written = transfer.written_bytes;
        let temporary_path = transfer.temporary_path.clone();
        drop(transfer.file);
        let _ = fs::remove_file(&temporary_path);
        return Err(format!("Model import was incomplete: {written} of {expected} bytes received."));
    }
    if let Err(error) = transfer.file.sync_all() {
        let temporary_path = transfer.temporary_path.clone();
        drop(transfer.file);
        let _ = fs::remove_file(&temporary_path);
        return Err(format!("Could not flush imported model to storage: {error}"));
    }
    drop(transfer.file);
    if let Err(error) = verify_gguf_magic(&transfer.temporary_path) {
        let _ = fs::remove_file(&transfer.temporary_path);
        return Err(error);
    }
    fs::rename(&transfer.temporary_path, &transfer.final_path).map_err(|e| { let _=fs::remove_file(&transfer.temporary_path); format!("Could not finalize model import: {e}") })?;
    Ok(ModelInfo { display_name:transfer.name.trim_end_matches(".gguf").to_string(), file_name:transfer.name, size_bytes:transfer.expected_bytes })
}

#[tauri::command]
fn abort_model_import(transfer_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let mut lock = state.model_transfer.lock().map_err(|_| "Model import lock failed".to_string())?;
    if lock.as_ref().map(|t|t.id.as_str()) == Some(transfer_id.as_str()) {
        if let Some(transfer) = lock.take() { drop(transfer.file); let _=fs::remove_file(transfer.temporary_path); }
    }
    Ok(())
}


fn external_runtime_spec(provider: &str) -> Result<(&'static str, &'static str, &'static str), String> {
    match provider {
        "ollama" => Ok(("Ollama", "http://127.0.0.1:11434", "http://127.0.0.1:11434/api/tags")),
        "lm-studio" => Ok(("LM Studio", "http://127.0.0.1:1234", "http://127.0.0.1:1234/v1/models")),
        _ => Err("Unsupported local runtime. Choose Ollama or LM Studio.".into()),
    }
}

fn parse_external_runtime_models(provider: &str, payload: &Value) -> Vec<LocalRuntimeModel> {
    let rows = if provider == "ollama" {
        payload.get("models").and_then(Value::as_array)
    } else if provider == "lm-studio" {
        payload.get("data").and_then(Value::as_array)
    } else {
        None
    };
    let mut seen = HashSet::new();
    rows.into_iter().flatten().filter_map(|row| {
        let raw_id = if provider == "ollama" {
            row.get("model").or_else(|| row.get("name"))
        } else {
            row.get("id")
        };
        let model_id = raw_id.and_then(Value::as_str)?.trim().to_string();
        if model_id.is_empty() || model_id.len() > 512 || !seen.insert(model_id.clone()) {
            return None;
        }
        let size_bytes = if provider == "ollama" {
            row.get("size").and_then(Value::as_u64)
        } else {
            None
        };
        Some(LocalRuntimeModel { model_id, size_bytes })
    }).collect()
}

#[tauri::command]
async fn discover_local_runtimes() -> Result<Vec<LocalRuntimeStatus>, String> {
    let client = Client::builder().timeout(Duration::from_millis(1400))
        .build().map_err(|error| format!("Could not prepare local runtime discovery: {error}"))?;
    let specs = [
        ("ollama", "Ollama", "http://127.0.0.1:11434", "http://127.0.0.1:11434/api/tags"),
        ("lm-studio", "LM Studio", "http://127.0.0.1:1234", "http://127.0.0.1:1234/v1/models"),
    ];
    let mut discovered = Vec::with_capacity(specs.len());
    for (provider, display_name, base_url, models_url) in specs {
        let status = match client.get(models_url).send().await {
            Ok(response) if response.status().is_success() => {
                match response.json::<Value>().await {
                    Ok(payload) => {
                        let models = parse_external_runtime_models(provider, &payload);
                        let description = if models.is_empty() {
                            "Server is reachable, but it did not return any model entries.".to_string()
                        } else {
                            format!("Connected · {} model(s) reported by the local server.", models.len())
                        };
                        LocalRuntimeStatus {
                            provider: provider.into(),
                            display_name: display_name.into(),
                            base_url: base_url.into(),
                            available: true,
                            status: description,
                            models,
                        }
                    }
                    Err(error) => LocalRuntimeStatus {
                        provider: provider.into(),
                        display_name: display_name.into(),
                        base_url: base_url.into(),
                        available: false,
                        status: format!("Server responded with unreadable model metadata: {error}"),
                        models: Vec::new(),
                    }
                }
            }
            Ok(response) => LocalRuntimeStatus {
                provider: provider.into(),
                display_name: display_name.into(),
                base_url: base_url.into(),
                available: false,
                status: format!("Local server returned HTTP {}.", response.status()),
                models: Vec::new(),
            },
            Err(_) => LocalRuntimeStatus {
                provider: provider.into(),
                display_name: display_name.into(),
                base_url: base_url.into(),
                available: false,
                status: "Not running or not reachable on this device. Start its local API server and retry.".into(),
                models: Vec::new(),
            }
        };
        discovered.push(status);
    }
    Ok(discovered)
}

#[tauri::command]
async fn start_external_runtime(
    provider: String,
    model_id: String,
    state: State<'_, AppState>,
) -> Result<RuntimeInfo, String> {
    let started = Instant::now();
    let model_id = model_id.trim();
    if model_id.is_empty() || model_id.len() > 512 {
        return Err("A valid local model identifier is required.".into());
    }
    let (display_name, base_url, models_url) = external_runtime_spec(provider.trim())?;
    let client = Client::builder().timeout(Duration::from_secs(4))
        .build().map_err(|error| error.to_string())?;
    let response = client.get(models_url).send().await
        .map_err(|error| format!("{display_name} is not reachable at {base_url}: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("{display_name} returned HTTP {} while listing local models.", response.status()));
    }
    let payload = response.json::<Value>().await.map_err(|error| format!("{display_name} returned invalid model metadata: {error}"))?;
    let models = parse_external_runtime_models(provider.trim(), &payload);
    if !models.iter().any(|model| model.model_id == model_id) {
        return Err(format!("Model '{model_id}' was not listed by the {display_name} local server. Refresh the runtime list and try again."));
    }

    let mut current = state.runtime.lock().map_err(|_| "Runtime state lock failed".to_string())?;
    if let Some(runtime) = current.as_mut() {
        let still_running = match runtime.child.as_mut() {
            Some(child) => child.try_wait().map_err(|error| error.to_string())?.is_none(),
            None => true,
        };
        if still_running {
            return Err("A model is already connected. Disconnect or unload it before switching models.".into());
        }
        *current = None;
    }
    *current = Some(RuntimeProcess {
        child: None,
        token: None,
        base_url: base_url.into(),
        model_id: model_id.to_string(),
        backend: display_name.into(),
    });
    Ok(RuntimeInfo {
        model_name: model_id.to_string(),
        backend: format!("{display_name} · existing local server"),
        startup_ms: started.elapsed().as_millis(),
    })
}

fn available_loopback_port() -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Could not reserve a local inference port: {e}"))?;
    listener.local_addr().map(|a|a.port()).map_err(|e|e.to_string())
}

#[tauri::command]
async fn start_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    model_file: String,
    context_size: u32,
    gpu_layers: u32,
    threads: u32,
) -> Result<RuntimeInfo, String> {
    let started = Instant::now();
    let model_name = Path::new(&model_file).file_name()
        .ok_or("Invalid model filename")?.to_string_lossy().to_string();
    if model_name != model_file || !model_name.to_lowercase().ends_with(".gguf") {
        return Err("Model must be a GGUF file selected from Titan Model Library.".into());
    }
    {
        let mut current = state.runtime.lock().map_err(|_| "Runtime state lock failed")?;
        if let Some(runtime) = current.as_mut() {
            let still_running = match runtime.child.as_mut() {
                Some(child) => child.try_wait().map_err(|error| error.to_string())?.is_none(),
                None => true,
            };
            if still_running {
                return Err("A model is already connected. Unload or disconnect it before switching models.".into());
            }
            *current = None;
        }
    }
    let root = models_dir(&app)?;
    let model_path = root.join(&model_name).canonicalize()
        .map_err(|error| format!("Model not found in Titan library: {error}"))?;
    if !model_path.starts_with(&root.canonicalize().map_err(|error| error.to_string())?) {
        return Err("Model path is outside Titan storage.".into());
    }
    let profile = get_hardware_profile(app.clone())?;
    let safe_context = context_size.clamp(2048, 131072);
    let safe_threads = threads.clamp(1, profile.cpu_cores.max(1) as u32);
    let requested_gpu_layers = gpu_layers.min(999);
    let (binary, backend) = if requested_gpu_layers > 0 {
        let (gpu_binary, backend) = gpu_runtime_binary(&app)?;
        let device_list = list_runtime_devices(&gpu_binary)?;
        let matching = profile.gpu_devices.iter().any(|device| {
            device.inference_supported && runtime_matches_gpu(&device_list, device)
        });
        if !matching {
            return Err(format!("{} was requested, but no supported GPU was enumerated for this device. Choose CPU fallback or install a supported driver/runtime.", backend));
        }
        (gpu_binary, backend)
    } else {
        (runtime_binary(&app)?, "CPU".into())
    };

    let token = Uuid::new_v4().to_string();
    let port = available_loopback_port()?;
    let log_dir = app_data(&app)?.join("logs");
    fs::create_dir_all(&log_dir).map_err(|error| error.to_string())?;
    let log_path = log_dir.join("llama-server.log");
    let log_file = fs::OpenOptions::new().create(true).append(true).open(&log_path)
        .map_err(|error| format!("Could not open native runtime log: {error}"))?;
    let stdout_log = log_file.try_clone().map_err(|error| error.to_string())?;
    let mut command = Command::new(&binary);
    command.arg("--model").arg(&model_path)
        .arg("--host").arg("127.0.0.1")
        .arg("--port").arg(port.to_string())
        .arg("--api-key").arg(&token)
        .arg("--ctx-size").arg(safe_context.to_string())
        .arg("--n-gpu-layers").arg(requested_gpu_layers.to_string())
        .arg("--threads").arg(safe_threads.to_string())
        .arg("--threads-batch").arg(safe_threads.to_string())
        .arg("--cache-prompt")
        .arg("--parallel").arg("1")
        .stdin(Stdio::null()).stdout(Stdio::from(stdout_log)).stderr(Stdio::from(log_file));
    #[cfg(target_os = "linux")]
    if requested_gpu_layers > 0 {
        let resources = app.path().resource_dir().map_err(|error| error.to_string())?;
        let resource_path = resources.join("resources");
        let existing = std::env::var("LD_LIBRARY_PATH").unwrap_or_default();
        let combined = if existing.is_empty() {
            resource_path.to_string_lossy().to_string()
        } else {
            format!("{}:{}", resource_path.display(), existing)
        };
        command.env("LD_LIBRARY_PATH", combined);
    }
    let mut child = command.spawn()
        .map_err(|error| format!("Could not start llama.cpp {backend} runtime: {error}. Runtime log: {}", log_path.display()))?;
    let client = Client::builder().timeout(Duration::from_secs(2)).build().map_err(|error| error.to_string())?;
    let mut ready = false;
    for _ in 0..90 {
        if let Ok(response) = client.get(format!("http://127.0.0.1:{port}/health")).send().await {
            if response.status().is_success() { ready = true; break; }
        }
        if child.try_wait().map_err(|error| error.to_string())?.is_some() { break; }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    if !ready {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("llama.cpp {backend} runtime did not become ready. Check model, driver, backend and memory. Runtime log: {}", log_path.display()));
    }
    *state.runtime.lock().map_err(|_| "Runtime state lock failed")? =
        Some(RuntimeProcess {
            child: Some(child),
            token: Some(token),
            base_url: format!("http://127.0.0.1:{port}"),
            model_id: "local".into(),
            backend: format!("Titan Local Engine · llama.cpp {backend}"),
        });
    Ok(RuntimeInfo {
        model_name,
        backend: format!("Titan Local Engine · llama.cpp {backend}"),
        startup_ms: started.elapsed().as_millis(),
    })
}
#[tauri::command]
fn stop_runtime(state: State<'_, AppState>) -> Result<(), String> {
    let mut lock = state.runtime.lock().map_err(|_| "Runtime state lock failed".to_string())?;
    if let Some(runtime) = lock.take() { drop(runtime); }
    Ok(())
}

fn process_chat_sse_line(
    line: &str,
    app: &AppHandle,
    generation_id: &str,
    output_text: &mut String,
    tool_calls: &mut HashMap<usize, Value>,
    usage: &mut Option<Value>,
) -> Result<bool, String> {
    let data = match line.trim().strip_prefix("data:") {
        Some(value) => value.trim(),
        None => return Ok(false),
    };
    if data == "[DONE]" { return Ok(true); }
    if data.is_empty() { return Ok(false); }
    let chunk: Value = serde_json::from_str(data)
        .map_err(|error| format!("Invalid local streaming response: {error}"))?;
    if let Some(value) = chunk.get("usage") { *usage = Some(value.clone()); }
    let choices = match chunk.get("choices").and_then(Value::as_array) {
        Some(value) => value,
        None => return Ok(false),
    };
    for choice in choices {
        let delta = match choice.get("delta") {
            Some(value) => value,
            None => continue,
        };
        if let Some(content) = delta.get("content").and_then(Value::as_str) {
            if !content.is_empty() {
                output_text.push_str(content);
                let _ = app.emit("titan-generation-chunk", serde_json::json!({
                    "generationId": generation_id,
                    "content": content
                }));
            }
        }
        if let Some(fragments) = delta.get("tool_calls").and_then(Value::as_array) {
            for fragment in fragments {
                let index = fragment.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
                if index >= 32 { return Err("Local model returned too many parallel tool calls.".into()); }
                let record = tool_calls.entry(index).or_insert_with(|| serde_json::json!({
                    "id": "",
                    "type": "function",
                    "function": { "name": "", "arguments": "" }
                }));
                if let Some(id) = fragment.get("id").and_then(Value::as_str) {
                    record["id"] = Value::String(id.to_string());
                }
                if let Some(kind) = fragment.get("type").and_then(Value::as_str) {
                    record["type"] = Value::String(kind.to_string());
                }
                if let Some(function) = fragment.get("function") {
                    if let Some(name) = function.get("name").and_then(Value::as_str) {
                        let current = record["function"]["name"].as_str().unwrap_or("").to_string();
                        record["function"]["name"] = Value::String(format!("{current}{name}"));
                    }
                    if let Some(arguments) = function.get("arguments").and_then(Value::as_str) {
                        let current = record["function"]["arguments"].as_str().unwrap_or("").to_string();
                        record["function"]["arguments"] = Value::String(format!("{current}{arguments}"));
                    }
                }
            }
        }
    }
    Ok(false)
}

#[tauri::command]
async fn native_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    messages: Vec<Value>,
    tools: Vec<Value>,
    max_tokens: u32,
    generation_id: Option<String>,
) -> Result<Value, String> {
    let client = Client::builder().timeout(Duration::from_secs(3600))
        .build().map_err(|error| error.to_string())?;
    let (token, base_url, model_id, backend) = {
        let lock = state.runtime.lock().map_err(|_| "Runtime state lock failed".to_string())?;
        let runtime = lock.as_ref().ok_or("Load a local model first.")?;
        (runtime.token.clone(), runtime.base_url.clone(), runtime.model_id.clone(), runtime.backend.clone())
    };
    let id = generation_id.filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let (cancel_sender, mut cancel_receiver) = tokio::sync::watch::channel(false);
    state.generations.lock().map_err(|_| "Generation state lock failed".to_string())?
        .insert(id.clone(), cancel_sender);

    let mut body = serde_json::json!({
        "model":model_id,
        "messages":messages,
        "stream":true,
        "stream_options":{"include_usage":true},
        "temperature":0.25,
        "max_tokens":max_tokens.clamp(128,8192)
    });
    if !tools.is_empty() {
        body["tools"] = Value::Array(tools);
        body["tool_choice"] = Value::String("auto".into());
    }
    let request = async {
        let mut request = client
            .post(format!("{base_url}/v1/chat/completions"))
            .json(&body);
        if let Some(token) = token.as_deref() {
            request = request.bearer_auth(token);
        }
        let response = request.send().await
            .map_err(|error| format!("{backend} local inference request failed: {error}"))?;
        let status = response.status();
        if !status.is_success() {
            let error_body = response.text().await.unwrap_or_default();
            return Err(format!("{backend} returned HTTP {status}: {}", error_body.chars().take(1200).collect::<String>()));
        }

        let mut stream = response.bytes_stream();
        let mut pending = Vec::<u8>::new();
        let mut content = String::new();
        let mut tool_calls = HashMap::<usize, Value>::new();
        let mut usage: Option<Value> = None;
        let mut done = false;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|error| format!("Local inference stream failed: {error}"))?;
            pending.extend_from_slice(&chunk);
            while let Some(position) = pending.iter().position(|byte| *byte == b'\n') {
                let mut line = pending.drain(..=position).collect::<Vec<_>>();
                if line.last() == Some(&b'\n') { line.pop(); }
                if line.last() == Some(&b'\r') { line.pop(); }
                let line = String::from_utf8_lossy(&line);
                if process_chat_sse_line(&line, &app, &id, &mut content, &mut tool_calls, &mut usage)? {
                    done = true;
                    break;
                }
            }
            if done { break; }
        }
        if !done && !pending.is_empty() {
            let line = String::from_utf8_lossy(&pending);
            let _ = process_chat_sse_line(&line, &app, &id, &mut content, &mut tool_calls, &mut usage)?;
        }
        let mut message = serde_json::json!({
            "role":"assistant",
            "content": if content.is_empty() { Value::Null } else { Value::String(content) }
        });
        if !tool_calls.is_empty() {
            let mut ordered = tool_calls.into_iter().collect::<Vec<_>>();
            ordered.sort_by_key(|(index, _)| *index);
            message["tool_calls"] = Value::Array(ordered.into_iter().map(|(_, call)| call).collect());
        }
        let mut result = serde_json::json!({"choices":[{"message":message}]});
        if let Some(usage) = usage { result["usage"] = usage; }
        Ok(result)
    };
    let result = tokio::select! {
        value = request => value,
        _ = cancel_receiver.changed() => Err("Generation stopped by the user.".to_string()),
    };
    if let Ok(mut generations) = state.generations.lock() {
        generations.remove(&id);
    }
    result
}

#[tauri::command]
fn cancel_native_chat(generation_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let generations = state.generations.lock()
        .map_err(|_| "Generation state lock failed".to_string())?;
    if let Some(sender) = generations.get(&generation_id) {
        let _ = sender.send(true);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // Remove interrupted model-import fragments from a previous app session.
            if let Ok(data_dir) = app.path().app_local_data_dir() {
                let model_dir = data_dir.join("models");
                if let Ok(entries) = fs::read_dir(model_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if (name.starts_with(".import-") || name.starts_with(".local-")) && name.ends_with(".part") {
                            let _ = fs::remove_file(entry.path());
                        }
                    }
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_hardware_profile, pick_project_folder, create_workspace_project, scan_local_models, list_model_search_folders, add_model_search_folder, remove_model_search_folder, import_discovered_model, project_tree, project_read_file, project_search,
            project_stage_write_file, project_discard_staged_write, project_apply_staged_write,
            project_rename_file, project_delete_file, project_list_backups, project_restore_backup, project_create_folder, project_run_task,
            list_models, hf_search_models, hf_model_files, hf_model_card, download_hf_model_file, list_hf_downloads, pause_hf_download, resume_hf_download, cancel_hf_download, delete_local_model, begin_model_import, append_model_import_chunk, finish_model_import, abort_model_import, start_runtime, stop_runtime, native_chat, cancel_native_chat
        ])
        .run(tauri::generate_context!())
        .expect("error while running Titan LLM Studio");
}

#[cfg(test)]
mod hardware_detection_tests {
    use super::*;

    #[test]
    fn dxdiag_reports_dedicated_and_shared_memory_separately() {
        let report = r#"
Display Devices
Card name: AMD Radeon RX 6600
Dedicated Memory: 8,176 MB
Shared Memory: 8,136 MB
Driver Version: 32.0.21045.16010
Card name: AMD Radeon(TM) Graphics
Dedicated Memory: 512 MB
Shared Memory: 8,136 MB
"#;
        let devices = parse_dxdiag_memory_report(report);
        assert_eq!(devices.len(), 2);
        assert_eq!(devices[0].name, "AMD Radeon RX 6600");
        assert_eq!(devices[0].dedicated_memory_bytes, Some(8176 * 1024 * 1024));
        assert_eq!(devices[0].shared_memory_bytes, Some(8136 * 1024 * 1024));
        assert_eq!(devices[1].dedicated_memory_bytes, Some(512 * 1024 * 1024));
    }

    #[test]
    fn dxdiag_parser_does_not_turn_shared_ram_into_dedicated_vram() {
        let report = "Display Devices\nCard name: Intel Graphics\nShared Memory: 7 GB\n";
        let devices = parse_dxdiag_memory_report(report);
        assert_eq!(devices[0].dedicated_memory_bytes, None);
        assert_eq!(devices[0].shared_memory_bytes, Some(7 * 1024 * 1024 * 1024));
    }


    #[test]
    fn ollama_model_list_parsing_uses_real_model_ids_and_sizes() {
        let payload = serde_json::json!({
            "models": [
                {"name":"qwen3:8b", "model":"qwen3:8b", "size": 5_100_000_000u64},
                {"name":"llama3.2:latest", "size": 2_000_000_000},
                {"name":"qwen3:8b", "size": 5_100_000_000u64}
            ]
        });
        let models = parse_external_runtime_models("ollama", &payload);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].model_id, "qwen3:8b");
        assert_eq!(models[0].size_bytes, Some(5_100_000_000u64));
        assert_eq!(models[1].model_id, "llama3.2:latest");
    }

    #[test]
    fn lm_studio_model_list_parsing_uses_openai_model_ids() {
        let payload = serde_json::json!({
            "data": [
                {"id":"qwen/qwen3-8b-instruct", "object":"model"},
                {"id":"mistral/ministral-8b", "object":"model"}
            ]
        });
        let models = parse_external_runtime_models("lm-studio", &payload);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].model_id, "qwen/qwen3-8b-instruct");
        assert_eq!(models[0].size_bytes, None);
    }

    #[test]
    fn external_runtime_endpoints_are_loopback_only() {
        let (_, ollama_url, _) = external_runtime_spec("ollama").unwrap();
        let (_, lm_studio_url, _) = external_runtime_spec("lm-studio").unwrap();
        assert!(ollama_url.starts_with("http://127.0.0.1:"));
        assert!(lm_studio_url.starts_with("http://127.0.0.1:"));
        assert!(external_runtime_spec("remote").is_err());
    }

    #[test]
    fn gguf_header_validation_accepts_only_the_real_magic_prefix() {
        let valid = std::env::temp_dir().join(format!("titan-valid-{}.gguf", Uuid::new_v4()));
        fs::write(&valid, b"GGUF\0\0\0\0").unwrap();
        assert!(verify_gguf_magic(&valid).is_ok());
        let _ = fs::remove_file(&valid);

        let invalid = std::env::temp_dir().join(format!("titan-invalid-{}.gguf", Uuid::new_v4()));
        fs::write(&invalid, b"<!DOCTYPE html>").unwrap();
        assert!(verify_gguf_magic(&invalid).is_err());
        let _ = fs::remove_file(&invalid);
    }

    #[test]
    fn backup_file_creates_unique_sessions_that_list_with_matching_sha256() {
        let root = std::env::temp_dir().join(format!("titan-backup-test-{}", Uuid::new_v4()));
        let source = root.join("src").join("main.rs");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::write(&source, b"before").unwrap();

        let first = backup_file(&root, &source, "edit").unwrap();
        fs::write(&source, b"after").unwrap();
        let second = backup_file(&root, &source, "edit").unwrap();
        assert_ne!(first, second);

        let backup_root = root.join(".titan-backups");
        for (backup, expected) in [(first, b"before".as_slice()), (second, b"after".as_slice())] {
            let backup_id = backup.strip_prefix(&backup_root).unwrap().to_string_lossy().replace('\\', "/");
            let (session, source_relative, timestamp_ms) = backup_relative_parts(&backup_id).unwrap();
            assert_eq!(source_relative, PathBuf::from("src/main.rs"));
            let session_root = backup_root.join(&session);
            let mut listed = Vec::new();
            let mut hashed_bytes = 0u64;
            collect_backup_files(
                &backup_root,
                &session_root,
                &session_root,
                &session,
                timestamp_ms,
                &mut listed,
                &mut hashed_bytes,
                0,
            ).unwrap();
            assert_eq!(listed.len(), 1);
            assert_eq!(listed[0]["sourcePath"], "src/main.rs");
            assert_eq!(listed[0]["sha256"], sha256_hex(expected));
            assert_eq!(listed[0]["restorable"], true);
        }

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn backup_identifiers_are_project_relative_and_include_the_original_path() {
        let (session, source, timestamp) = backup_relative_parts("1766469000000-approved-edit/src/main.rs").unwrap();
        assert_eq!(session, "1766469000000-approved-edit");
        assert_eq!(source, PathBuf::from("src/main.rs"));
        assert_eq!(timestamp, 1766469000000);
        assert!(backup_relative_parts("../../etc/passwd").is_err());
        assert!(backup_relative_parts("not-a-session/src/main.rs").is_err());
        assert!(backup_relative_parts("1766469000000-approved-edit").is_err());
    }

    #[test]
    fn project_task_spec_is_a_fixed_allowlist_with_no_user_supplied_arguments() {
        let root = std::env::temp_dir().join(format!("titan-task-spec-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("package.json"), r#"{"name":"fixture"}"#).unwrap();
        fs::write(root.join("Cargo.toml"), "[package]\nname='fixture'\nversion='0.1.0'\nedition='2021'\n").unwrap();

        let node = project_task_spec("node-test", &root).unwrap();
        assert_eq!(node.program, "node");
        assert_eq!(node.args, vec!["--test"]);

        let check = project_task_spec("cargo-check", &root).unwrap();
        assert_eq!(check.program, "cargo");
        assert_eq!(check.args, vec!["check"]);

        let test = project_task_spec("cargo-test", &root).unwrap();
        assert_eq!(test.program, "cargo");
        assert_eq!(test.args, vec!["test", "--lib"]);

        assert!(project_task_spec("shell", &root).is_err());
        assert!(project_task_spec("node-test --eval", &root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn project_task_spec_requires_the_matching_project_manifest() {
        let root = std::env::temp_dir().join(format!("titan-task-empty-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        assert!(project_task_spec("node-test", &root).is_err());
        assert!(project_task_spec("cargo-check", &root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn project_task_spec_is_a_fixed_allowlist_with_no_user_supplied_arguments() {
        let root = std::env::temp_dir().join(format!("titan-task-spec-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("package.json"), r#"{"name":"fixture"}"#).unwrap();
        fs::write(root.join("Cargo.toml"), "[package]\nname='fixture'\nversion='0.1.0'\nedition='2021'\n").unwrap();

        let node = project_task_spec("node-test", &root).unwrap();
        assert_eq!(node.program, "node");
        assert_eq!(node.args, vec!["--test"]);

        let check = project_task_spec("cargo-check", &root).unwrap();
        assert_eq!(check.program, "cargo");
        assert_eq!(check.args, vec!["check"]);

        let test = project_task_spec("cargo-test", &root).unwrap();
        assert_eq!(test.program, "cargo");
        assert_eq!(test.args, vec!["test", "--lib"]);

        assert!(project_task_spec("shell", &root).is_err());
        assert!(project_task_spec("node-test --eval", &root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn project_task_spec_requires_the_matching_project_manifest() {
        let root = std::env::temp_dir().join(format!("titan-task-empty-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        assert!(project_task_spec("node-test", &root).is_err());
        assert!(project_task_spec("cargo-check", &root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn task_output_is_truncated_but_the_reader_drains_the_process_pipe() {
        let input = "x".repeat(64 * 1024 + 100);
        let (output, truncated) = read_task_output(input.as_bytes(), 64 * 1024).unwrap();
        assert!(truncated);
        assert_eq!(output.len(), 64 * 1024);
    }

    #[test]
    fn staged_change_sha256_is_stable_and_content_sensitive() {
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_ne!(sha256_hex(b"approved"), sha256_hex(b"tampered"));
    }

    #[test]
    fn staged_approval_rejects_tampered_content_and_changed_original_files() {
        let original = sha256_hex(b"before");
        let proposed = sha256_hex(b"after");
        assert!(approval_hash_matches(&proposed, "after", &proposed));
        assert!(!approval_hash_matches(&proposed, "tampered", &proposed));
        assert!(!approval_hash_matches(&original, "after", &proposed));
        assert!(original_file_hash_matches(Some(&original), Some(&original)));
        assert!(!original_file_hash_matches(Some(&sha256_hex(b"edited elsewhere")), Some(&original)));
        assert!(original_file_hash_matches(None, None));
        assert!(!original_file_hash_matches(Some(&original), None));
    }

    #[test]
    fn project_file_filter_keeps_safe_dot_config_but_hides_secrets_and_git_internals() {
        assert!(!should_skip_project_entry(".github", true));
        assert!(!should_skip_project_entry(".env.example", false));
        assert!(!should_skip_project_entry(".gitignore", false));
        assert!(should_skip_project_entry(".git", true));
        assert!(should_skip_project_entry(".env", false));
        assert!(should_skip_project_entry(".titan-backups", true));
    }
}

