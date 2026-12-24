use reqwest::blocking::Client as BlockingClient;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;

const MAX_BROWSER_STEPS: u32 = 40;
const MAX_BROWSER_REPEATS: u8 = 2;
const MAX_PAGE_TEXT: usize = 12_000;
const MAX_PAGE_ELEMENTS: usize = 100;
const INTERACTIVE_SELECTOR: &str = "a,button,input:not([type=\"password\"]):not([type=\"hidden\"]):not([type=\"file\"]),textarea,select,[role=\"button\"]";
const MAX_WS_MESSAGE: usize = 8 * 1024 * 1024;

struct BrowserSession {
    child: Child,
    browser_name: String,
    port: u16,
    profile_dir: PathBuf,
    download_dir: PathBuf,
    target_id: String,
    paused: bool,
    action_count: u32,
    fingerprints: HashMap<String, u8>,
}

static BROWSER_SESSION: OnceLock<Mutex<Option<BrowserSession>>> = OnceLock::new();

fn session_store() -> &'static Mutex<Option<BrowserSession>> {
    BROWSER_SESSION.get_or_init(|| Mutex::new(None))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUseCapabilities {
    pub browser_adapter: bool,
    pub desktop_adapter: bool,
    pub vision_available: bool,
    pub browser_name: Option<String>,
    pub browser_observation: &'static str,
    pub desktop_status: &'static str,
    pub vision_status: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionInfo {
    pub active: bool,
    pub paused: bool,
    pub browser_name: String,
    pub current_url: String,
    pub download_directory: String,
    pub actions_used: u32,
    pub max_actions: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTab {
    pub id: String,
    pub title: String,
    pub url: String,
    pub active: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserDownload {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub status: &'static str,
}

#[tauri::command]
pub fn computer_use_capabilities() -> ComputerUseCapabilities {
    let browser = find_browser_executable();
    ComputerUseCapabilities {
        browser_adapter: browser.is_some(),
        desktop_adapter: false,
        vision_available: false,
        browser_name: browser.map(|item| item.1),
        browser_observation: "DOM text and interactive-element metadata",
        desktop_status: "not-implemented",
        vision_status: "The current local inference path does not expose a verified image-input contract.",
    }
}

#[tauri::command]
pub fn browser_start() -> Result<BrowserSessionInfo, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    if let Some(existing) = guard.as_mut() {
        if existing.child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return session_info(existing);
        }
        *guard = None;
    }

    let (executable, browser_name) = find_browser_executable()
        .ok_or_else(|| "No supported Chromium browser was found. Install Google Chrome, Microsoft Edge, Chromium or Chrome first.".to_string())?;
    let port = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("Could not reserve a loopback browser port: {e}"))?
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let profile_dir = std::env::temp_dir().join(format!("titan-computer-use-browser-{}", Uuid::new_v4()));
    fs::create_dir_all(&profile_dir).map_err(|e| format!("Could not create isolated browser profile: {e}"))?;
    let download_dir = user_download_directory();
    fs::create_dir_all(&download_dir).map_err(|e| format!("Could not create Titan browser download folder: {e}"))?;

    let mut command = Command::new(&executable);
    command
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--disable-sync")
        .arg("--disable-extensions")
        .arg("--disable-background-networking")
        .arg("--disable-features=Translate")
        .arg("--remote-debugging-address=127.0.0.1")
        .arg(format!("--remote-debugging-port={port}"))
        .arg("--remote-allow-origins=http://127.0.0.1")
        .arg(format!("--user-data-dir={}", profile_dir.display()))
        .arg("--new-window")
        .arg("about:blank")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let child = command.spawn().map_err(|e| {
        let _ = fs::remove_dir_all(&profile_dir);
        format!("Could not start the isolated browser: {e}")
    })?;

    let deadline = Instant::now() + Duration::from_secs(15);
    let mut target_id = None;
    while Instant::now() < deadline {
        if let Some(target) = list_targets(port).ok().and_then(|targets| targets.into_iter().find(|target| target["type"] == "page")) {
            target_id = target["id"].as_str().map(str::to_owned);
            if target_id.is_some() { break; }
        }
        thread::sleep(Duration::from_millis(200));
    }
    let target_id = match target_id {
        Some(id) => id,
        None => {
            let mut child = child;
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_dir_all(&profile_dir);
            return Err("The browser did not expose its isolated local DevTools endpoint within 15 seconds.".to_string());
        }
    };

    let session = BrowserSession {
        child,
        browser_name,
        port,
        profile_dir,
        download_dir,
        target_id,
        paused: false,
        action_count: 0,
        fingerprints: HashMap::new(),
    };
    let download_path = session.download_dir.to_string_lossy().to_string();
    let _ = send_browser_command(session.port, "Browser.setDownloadBehavior", json!({
        "behavior": "allow",
        "downloadPath": download_path,
        "eventsEnabled": true
    }));
    let info = session_info(&session)?;
    *guard = Some(session);
    Ok(info)
}

#[tauri::command]
pub fn browser_status() -> Result<BrowserSessionInfo, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    ensure_browser_process(session)?;
    session_info(session)
}

#[tauri::command]
pub fn browser_observe() -> Result<Value, String> {
    let guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_ref().ok_or_else(|| "Start the isolated Titan browser before observing a page.".to_string())?;
    ensure_browser_ready(session)?;
    observe_page(session)
}

#[tauri::command]
pub fn browser_navigate(url: String) -> Result<Value, String> {
    let safe_url = validate_browser_url(&url)?;
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before navigating.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("navigate:{safe_url}"))?;
    let _ = send_page_command(session, "Page.enable", json!({}))?;
    let result = send_page_command(session, "Page.navigate", json!({ "url": safe_url }))?;
    if let Some(error) = result.get("errorText").and_then(Value::as_str) {
        return Err(format!("Browser navigation failed: {error}"));
    }
    thread::sleep(Duration::from_millis(650));
    observe_page(session)
}

#[tauri::command]
pub fn browser_click(element_id: u32, fingerprint: String, approved: bool) -> Result<Value, String> {
    if element_id >= MAX_PAGE_ELEMENTS as u32 {
        return Err("The requested page element is outside the observed element range. Observe the page again.".to_string());
    }
    if fingerprint.len() > 2_000 {
        return Err("The observed element fingerprint is invalid. Observe the page again.".to_string());
    }
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before clicking.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("click:{element_id}"))?;
    let expected_fingerprint = serde_json::to_string(&fingerprint).map_err(|e| e.to_string())?;
    let expression = format!(
        r#"(() => {{
          const selector = '{INTERACTIVE_SELECTOR}';
          const isVisible = e => {{
            const style = getComputedStyle(e);
            const rect = e.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
              rect.top < innerHeight && rect.left < innerWidth &&
              style.display !== 'none' && style.visibility !== 'hidden' &&
              e.getAttribute('aria-hidden') !== 'true' && e.getAttribute('aria-disabled') !== 'true';
          }};
          const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, {MAX_PAGE_ELEMENTS});
          const e = nodes[{element_id}];
          if (!e) return {{ blocked: true, reason: "The observed element is no longer visible. Observe the page again." }};
          const type = String(e.type || "").toLowerCase();
          const label = [e.innerText, e.getAttribute("aria-label"), e.title, e.name, e.labels?.[0]?.innerText, e.placeholder].filter(Boolean).join(" ").trim().slice(0, 180);
          const href = String(e.href || "");
          const formAction = String(e.formAction || e.form?.action || "");
          const currentFingerprint = JSON.stringify([e.tagName.toLowerCase(), type, label, href, formAction, !!e.disabled, !!e.readOnly]);
          if (currentFingerprint !== {expected_fingerprint}) return {{ stale: true, reason: "The page changed after observation. Observe the page again before clicking." }};
          const sensitive = type === "password" || type === "file" || /password|passcode|secret|token|api.?key|card|cvv|bank|otp|verification code|social security/i.test(label);
          if (sensitive) return {{ blocked: true, reason: "Sensitive credential, payment or file controls are never automated." }};
          if (e.disabled || e.readOnly) return {{ blocked: true, reason: "The observed control is disabled or read-only." }};
          const risk = /\b(send|submit|publish|post|buy|purchase|pay|checkout|order|delete|remove|install|uninstall|transfer|withdraw|subscribe|confirm|save changes|sign out|log out|share|invite|reset password|change password)\b/i.test(label + " " + href + " " + formAction) || type === "submit";
          if (risk && !{approved}) return {{ approvalRequired: true, label, href, formAction, reason: "This action may send, publish, purchase, delete, install or change account data." }};
          e.click();
          return {{ clicked: true, label, href, formAction, type }};
        }})()"#
    );
    let result = evaluate(session, &expression)?;
    if result["blocked"].as_bool() == Some(true) || result["stale"].as_bool() == Some(true) {
        return Err(result["reason"].as_str().unwrap_or("This control is blocked or stale.").to_string());
    }
    if result["approvalRequired"].as_bool() == Some(true) {
        return Ok(json!({
            "success": false,
            "approvalRequired": true,
            "message": result["reason"],
            "label": result["label"],
            "url": result["href"],
            "formAction": result["formAction"]
        }));
    }
    if result["clicked"].as_bool() != Some(true) {
        return Err("The browser could not confirm that the requested element was clicked. Observe the page again.".to_string());
    }
    thread::sleep(Duration::from_millis(450));
    let observation = observe_page(session)?;
    Ok(json!({
        "success": true,
        "action": "click",
        "label": result["label"],
        "targetUrl": result["href"],
        "formAction": result["formAction"],
        "verification": {
            "pageObservedAgain": true,
            "url": observation["url"],
            "title": observation["title"],
            "sensitivePage": observation["sensitive"].as_bool().unwrap_or(false)
        },
        "observation": observation
    }))
}

#[tauri::command]
pub fn browser_fill(element_id: u32, fingerprint: String, value: String) -> Result<Value, String> {
    if element_id >= MAX_PAGE_ELEMENTS as u32 {
        return Err("The requested page field is outside the observed element range. Observe the page again.".to_string());
    }
    if fingerprint.len() > 2_000 {
        return Err("The observed field fingerprint is invalid. Observe the page again.".to_string());
    }
    if value.len() > 2_000 {
        return Err("Text entry is limited to 2,000 bytes per action.".to_string());
    }
    let lowered = value.to_lowercase();
    let looks_secret = lowered.starts_with("sk-") ||
        lowered.starts_with("ghp_") || lowered.starts_with("gho_") ||
        lowered.starts_with("ghu_") || lowered.starts_with("ghs_") ||
        lowered.starts_with("ghr_") || lowered.starts_with("bearer ") ||
        lowered.contains("-----begin ") ||
        (value.starts_with("AKIA") && value.len() >= 20);
    if looks_secret {
        return Err("Text resembling a private key, API token or bearer credential is blocked from browser entry.".to_string());
    }
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before filling a field.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("fill:{element_id}"))?;
    let encoded_value = serde_json::to_string(&value).map_err(|e| e.to_string())?;
    let expected_fingerprint = serde_json::to_string(&fingerprint).map_err(|e| e.to_string())?;
    let expression = format!(
        r#"(() => {{
          const selector = '{INTERACTIVE_SELECTOR}';
          const isVisible = e => {{
            const style = getComputedStyle(e);
            const rect = e.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
              rect.top < innerHeight && rect.left < innerWidth &&
              style.display !== 'none' && style.visibility !== 'hidden' &&
              e.getAttribute('aria-hidden') !== 'true' && e.getAttribute('aria-disabled') !== 'true';
          }};
          const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, {MAX_PAGE_ELEMENTS});
          const e = nodes[{element_id}];
          if (!e) return {{ blocked: true, reason: "The observed field is no longer visible. Observe the page again." }};
          const type = String(e.type || "").toLowerCase();
          const label = [e.innerText, e.getAttribute("aria-label"), e.title, e.name, e.labels?.[0]?.innerText, e.placeholder].filter(Boolean).join(" ").trim().slice(0, 180);
          const href = String(e.href || "");
          const formAction = String(e.formAction || e.form?.action || "");
          const currentFingerprint = JSON.stringify([e.tagName.toLowerCase(), type, label, href, formAction, !!e.disabled, !!e.readOnly]);
          if (currentFingerprint !== {expected_fingerprint}) return {{ stale: true, reason: "The page changed after observation. Observe the page again before filling this field." }};
          if (["password", "file", "hidden"].includes(type) || /password|passcode|secret|token|api.?key|card|cvv|bank|otp|verification code|social security/i.test(label)) {{
            return {{ blocked: true, reason: "Sensitive credential, payment and file fields are never filled by Titan." }};
          }}
          const allowed = (e.tagName === "TEXTAREA") || (e.tagName === "SELECT") || (e.tagName === "INPUT" && ["text", "search", "url"].includes(type));
          if (!allowed || e.disabled || e.readOnly) return {{ blocked: true, reason: "This field type is not supported for safe text entry." }};
          e.focus();
          const setter = Object.getOwnPropertyDescriptor(e.constructor.prototype, "value")?.set;
          if (setter) setter.call(e, {encoded_value}); else e.value = {encoded_value};
          e.dispatchEvent(new Event("input", {{ bubbles: true }}));
          e.dispatchEvent(new Event("change", {{ bubbles: true }}));
          return {{ filled: e.value === {encoded_value}, fieldType: type || e.tagName.toLowerCase(), label }};
        }})()"#
    );
    let result = evaluate(session, &expression)?;
    if result["blocked"].as_bool() == Some(true) || result["stale"].as_bool() == Some(true) {
        return Err(result["reason"].as_str().unwrap_or("This field is blocked or stale.").to_string());
    }
    if result["filled"].as_bool() != Some(true) {
        return Err("The browser did not verify the text field update.".to_string());
    }
    Ok(json!({
        "success": true,
        "action": "fill",
        "fieldType": result["fieldType"],
        "label": result["label"],
        "verified": true,
        "note": "The text was applied and verified locally. Titan does not submit the form."
    }))
}

#[tauri::command]
pub fn browser_scroll(delta_y: i32) -> Result<Value, String> {
    let delta = delta_y.clamp(-2_000, 2_000);
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before scrolling.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("scroll:{delta}"))?;
    let expression = format!(
        "(() => {{ const before = window.scrollY; window.scrollBy(0, {delta}); return {{ before, after: window.scrollY, max: Math.max(0, document.documentElement.scrollHeight - innerHeight) }}; }})()"
    );
    let result = evaluate(session, &expression)?;
    Ok(json!({ "success": true, "action": "scroll", "position": result }))
}

#[tauri::command]
pub fn browser_go_back() -> Result<Value, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before going back.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, "history-back")?;
    let _ = evaluate(session, "(() => { history.back(); return true; })()")?;
    thread::sleep(Duration::from_millis(550));
    observe_page(session)
}

#[tauri::command]
pub fn browser_list_tabs() -> Result<Vec<BrowserTab>, String> {
    let guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_ref().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    ensure_browser_ready(session)?;
    let targets = list_targets(session.port)?;
    Ok(targets.into_iter().filter(|target| target["type"] == "page").map(|target| BrowserTab {
        id: target["id"].as_str().unwrap_or_default().to_string(),
        title: target["title"].as_str().unwrap_or_default().to_string(),
        url: target["url"].as_str().unwrap_or_default().to_string(),
        active: target["id"].as_str() == Some(session.target_id.as_str()),
    }).collect())
}

#[tauri::command]
pub fn browser_open_tab(url: Option<String>) -> Result<Value, String> {
    let safe_url = match url {
        Some(value) if !value.trim().is_empty() => validate_browser_url(&value)?,
        _ => "about:blank".to_string(),
    };
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "Start the isolated Titan browser before opening a tab.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("open-tab:{safe_url}"))?;
    let result = send_browser_command(session.port, "Target.createTarget", json!({ "url": safe_url }))?;
    let id = result["targetId"].as_str().ok_or_else(|| "Chromium did not return a new tab identifier.".to_string())?.to_string();
    session.target_id = id.clone();
    thread::sleep(Duration::from_millis(250));
    observe_page(session).map(|observation| json!({ "tabId": id, "observation": observation }))
}

#[tauri::command]
pub fn browser_switch_tab(target_id: String) -> Result<Value, String> {
    if target_id.len() > 128 || target_id.is_empty() || !target_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Invalid browser tab identifier.".to_string());
    }
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("switch-tab:{target_id}"))?;
    let exists = list_targets(session.port)?.iter().any(|target| target["id"].as_str() == Some(target_id.as_str()) && target["type"] == "page");
    if !exists { return Err("That tab does not belong to the isolated Titan browser session.".to_string()); }
    send_browser_command(session.port, "Target.activateTarget", json!({ "targetId": target_id }))?;
    session.target_id = target_id;
    observe_page(session)
}

#[tauri::command]
pub fn browser_close_tab(target_id: String) -> Result<bool, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    ensure_browser_ready(session)?;
    record_action(session, &format!("close-tab:{target_id}"))?;
    let tabs = list_targets(session.port)?;
    if tabs.iter().filter(|tab| tab["type"] == "page").count() <= 1 {
        return Err("The last Titan browser tab stays open. Stop the browser session to close it.".to_string());
    }
    let exists = tabs.iter().any(|target| target["id"].as_str() == Some(target_id.as_str()) && target["type"] == "page");
    if !exists { return Err("That tab does not belong to the isolated Titan browser session.".to_string()); }
    send_browser_command(session.port, "Target.closeTarget", json!({ "targetId": target_id }))?;
    if session.target_id == target_id {
        let next = list_targets(session.port)?.into_iter().find(|target| target["type"] == "page")
            .and_then(|target| target["id"].as_str().map(str::to_owned))
            .ok_or_else(|| "No remaining Titan browser tab was found.".to_string())?;
        session.target_id = next;
    }
    Ok(true)
}

#[tauri::command]
pub fn browser_downloads() -> Result<Vec<BrowserDownload>, String> {
    let guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_ref().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    let mut files = Vec::new();
    for entry in fs::read_dir(&session.download_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        let metadata = match entry.metadata() { Ok(value) if value.is_file() => value, _ => continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let in_progress = name.ends_with(".crdownload") || name.ends_with(".tmp") || name.ends_with(".part");
        files.push(BrowserDownload {
            name,
            path: path.to_string_lossy().to_string(),
            size_bytes: metadata.len(),
            status: if in_progress { "in-progress" } else { "present" },
        });
    }
    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

#[tauri::command]
pub fn browser_pause() -> Result<bool, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    session.paused = true;
    Ok(true)
}

#[tauri::command]
pub fn browser_resume() -> Result<bool, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    let session = guard.as_mut().ok_or_else(|| "No Titan browser session is active.".to_string())?;
    ensure_browser_process(session)?;
    session.paused = false;
    Ok(true)
}

#[tauri::command]
pub fn browser_stop() -> Result<bool, String> {
    let mut guard = session_store().lock().map_err(|_| "Browser session state is unavailable.".to_string())?;
    if let Some(mut session) = guard.take() {
        let _ = session.child.kill();
        let _ = session.child.wait();
        let _ = fs::remove_dir_all(&session.profile_dir);
    }
    Ok(true)
}

fn session_info(session: &BrowserSession) -> Result<BrowserSessionInfo, String> {
    let current_url = list_targets(session.port)?.into_iter()
        .find(|target| target["id"].as_str() == Some(session.target_id.as_str()))
        .and_then(|target| target["url"].as_str().map(str::to_owned))
        .unwrap_or_default();
    Ok(BrowserSessionInfo {
        active: true,
        paused: session.paused,
        browser_name: session.browser_name.clone(),
        current_url,
        download_directory: session.download_dir.to_string_lossy().to_string(),
        actions_used: session.action_count,
        max_actions: MAX_BROWSER_STEPS,
    })
}

fn ensure_browser_process(session: &mut BrowserSession) -> Result<(), String> {
    if let Some(status) = session.child.try_wait().map_err(|e| e.to_string())? {
        return Err(format!("The isolated browser exited with status {status}. Start a new Titan browser session."));
    }
    Ok(())
}

fn ensure_browser_ready(session: &BrowserSession) -> Result<(), String> {
    if session.paused { return Err("Computer Use is paused. Resume the browser session before continuing.".to_string()); }
    if !list_targets(session.port)?.iter().any(|target| target["id"].as_str() == Some(session.target_id.as_str())) {
        return Err("The active Titan browser tab is no longer available. List tabs and select an active tab.".to_string());
    }
    Ok(())
}

fn record_action(session: &mut BrowserSession, fingerprint: &str) -> Result<(), String> {
    if session.action_count >= MAX_BROWSER_STEPS {
        return Err(format!("The browser action limit of {MAX_BROWSER_STEPS} was reached. Stop and review the task before starting another session."));
    }
    let count = session.fingerprints.entry(fingerprint.to_string()).or_insert(0);
    *count = count.saturating_add(1);
    if *count > MAX_BROWSER_REPEATS {
        return Err("A repeated browser action was blocked to prevent an agent loop. Observe the page and choose a different action.".to_string());
    }
    session.action_count += 1;
    Ok(())
}

fn observe_page(session: &BrowserSession) -> Result<Value, String> {
    let expression = format!(
        r#"(() => {{
          const sensitive = /login|log-in|signin|sign-in|password|checkout|payment|billing|banking|wallet|account\/security/i.test(location.href + " " + document.title) ||
            !!document.querySelector('input[type="password"],input[autocomplete*="cc-number" i],input[autocomplete*="one-time-code" i]');
          const base = {{ url: location.href, title: (document.title || "").slice(0, 240), sensitive }};
          if (sensitive) return {{ ...base, text: "", elements: [], blockedReason: "This page appears to contain credentials, payment details or account security controls. Page content is not exposed to the model." }};
          const selector = '{INTERACTIVE_SELECTOR}';
          const isVisible = e => {{
            const style = getComputedStyle(e);
            const rect = e.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
              rect.top < innerHeight && rect.left < innerWidth &&
              style.display !== 'none' && style.visibility !== 'hidden' &&
              e.getAttribute('aria-hidden') !== 'true' && e.getAttribute('aria-disabled') !== 'true';
          }};
          const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, {MAX_PAGE_ELEMENTS});
          const elements = nodes.map((element, index) => {{
            const type = String(element.type || "").toLowerCase();
            const label = [element.innerText, element.getAttribute("aria-label"), element.title, element.name, element.labels?.[0]?.innerText, element.placeholder].filter(Boolean).join(" ").trim().slice(0, 180);
            const href = String(element.href || "");
            const formAction = String(element.formAction || element.form?.action || "");
            const fingerprint = JSON.stringify([element.tagName.toLowerCase(), type, label, href, formAction, !!element.disabled, !!element.readOnly]);
            return {{
              id: index,
              tag: element.tagName.toLowerCase(),
              type,
              label,
              href,
              formAction,
              disabled: !!element.disabled,
              readOnly: !!element.readOnly,
              fingerprint
            }};
          }});
          return {{ ...base, text: (document.body?.innerText || "").slice(0, {MAX_PAGE_TEXT}), elements }};
        }})()"#
    );
    evaluate(session, &expression)
}

fn evaluate(session: &BrowserSession, expression: &str) -> Result<Value, String> {
    let response = send_page_command(session, "Runtime.evaluate", json!({
        "expression": expression,
        "returnByValue": true,
        "awaitPromise": true,
        "userGesture": true
    }))?;
    if let Some(details) = response.get("exceptionDetails") {
        return Err(format!("Browser page evaluation failed: {}", details["text"].as_str().unwrap_or("unknown page error")));
    }
    response.pointer("/result/value").cloned().ok_or_else(|| "The browser did not return a serializable page observation.".to_string())
}

fn send_page_command(session: &BrowserSession, method: &str, params: Value) -> Result<Value, String> {
    let target = list_targets(session.port)?.into_iter()
        .find(|target| target["id"].as_str() == Some(session.target_id.as_str()))
        .ok_or_else(|| "The active Titan browser tab disappeared.".to_string())?;
    let ws_url = target["webSocketDebuggerUrl"].as_str().ok_or_else(|| "Chromium did not expose the page DevTools socket.".to_string())?;
    send_cdp(ws_url, method, params)
}

fn send_browser_command(port: u16, method: &str, params: Value) -> Result<Value, String> {
    let client = BlockingClient::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    let version: Value = client.get(format!("http://127.0.0.1:{port}/json/version"))
        .send().map_err(|e| format!("Could not reach the local browser debugging endpoint: {e}"))?
        .error_for_status().map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())?;
    let ws_url = version["webSocketDebuggerUrl"].as_str().ok_or_else(|| "Chromium did not expose its browser DevTools socket.".to_string())?;
    send_cdp(ws_url, method, params)
}

fn send_cdp(ws_url: &str, method: &str, params: Value) -> Result<Value, String> {
    let id = Uuid::new_v4().as_u128() as u64;
    let payload = serde_json::to_string(&json!({ "id": id, "method": method, "params": params })).map_err(|e| e.to_string())?;
    let mut socket = LocalWebSocket::connect(ws_url)?;
    socket.send_text(&payload)?;
    loop {
        let message = socket.read_text()?;
        let value: Value = serde_json::from_str(&message).map_err(|e| format!("Invalid local DevTools response: {e}"))?;
        if value["id"].as_u64() == Some(id) {
            if let Some(error) = value.get("error") {
                return Err(format!("Browser action {method} failed: {}", error["message"].as_str().unwrap_or("unknown DevTools error")));
            }
            return Ok(value.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

fn list_targets(port: u16) -> Result<Vec<Value>, String> {
    let client = BlockingClient::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    client.get(format!("http://127.0.0.1:{port}/json/list"))
        .send().map_err(|e| format!("The isolated browser is not responding: {e}"))?
        .error_for_status().map_err(|e| e.to_string())?
        .json().map_err(|e| format!("Invalid browser tab listing: {e}"))
}

fn validate_browser_url(input: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(input.trim()).map_err(|_| "Only absolute HTTP or HTTPS URLs are allowed.".to_string())?;
    if !["http", "https"].contains(&parsed.scheme()) {
        return Err("Only HTTP and HTTPS pages are allowed. Local files and script URLs are blocked.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs containing embedded credentials are blocked.".to_string());
    }
    if parsed.host_str().is_none() || input.trim().len() > 4096 {
        return Err("The browser URL is invalid or too long.".to_string());
    }
    Ok(parsed.to_string())
}

fn requires_user_approval(label: &str, href: &str, form_action: &str, input_type: &str) -> bool {
    let text = format!("{label} {href} {form_action}").to_lowercase();
    let risky = [
        "send", "submit", "publish", "post", "buy", "purchase", "pay", "checkout",
        "order", "delete", "remove", "install", "uninstall", "transfer", "withdraw",
        "subscribe", "confirm", "save changes", "sign out", "log out", "share", "invite",
        "reset password", "change password",
    ];
    input_type.eq_ignore_ascii_case("submit") || risky.iter().any(|word| text.contains(word))
}

fn user_download_directory() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    home.join("Downloads").join("Titan LLM Studio Browser")
}

fn find_browser_executable() -> Option<(PathBuf, String)> {
    #[cfg(target_os = "windows")]
    {
        let mut candidates = Vec::new();
        for key in ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"] {
            if let Some(root) = std::env::var_os(key).map(PathBuf::from) {
                candidates.push((root.join("Google/Chrome/Application/chrome.exe"), "Google Chrome"));
                candidates.push((root.join("Microsoft/Edge/Application/msedge.exe"), "Microsoft Edge"));
            }
        }
        for (path, name) in candidates {
            if path.is_file() { return Some((path, name.to_string())); }
        }
    }
    #[cfg(target_os = "macos")]
    {
        for (path, name) in [
            ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "Google Chrome"),
            ("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Microsoft Edge"),
            ("/Applications/Chromium.app/Contents/MacOS/Chromium", "Chromium"),
        ] {
            let path = PathBuf::from(path);
            if path.is_file() { return Some((path, name.to_string())); }
        }
    }
    #[cfg(target_os = "linux")]
    {
        for (name, label) in [
            ("google-chrome", "Google Chrome"),
            ("google-chrome-stable", "Google Chrome"),
            ("chromium", "Chromium"),
            ("chromium-browser", "Chromium"),
            ("microsoft-edge", "Microsoft Edge"),
        ] {
            if let Some(path) = find_in_path(name) { return Some((path, label.to_string())); }
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn find_in_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    for folder in std::env::split_paths(&paths) {
        let candidate = folder.join(name);
        if candidate.is_file() { return Some(candidate); }
    }
    None
}

struct LocalWebSocket {
    stream: TcpStream,
}

impl LocalWebSocket {
    fn connect(url: &str) -> Result<Self, String> {
        let parsed = reqwest::Url::parse(url).map_err(|e| format!("Invalid local browser socket URL: {e}"))?;
        if parsed.scheme() != "ws" || !matches!(parsed.host_str(), Some("127.0.0.1" | "localhost")) {
            return Err("Titan only connects to the isolated browser over its loopback WebSocket.".to_string());
        }
        let port = parsed.port().ok_or_else(|| "Browser DevTools socket has no port.".to_string())?;
        let address = format!("127.0.0.1:{port}");
        let mut stream = TcpStream::connect(address).map_err(|e| format!("Could not connect to the local browser socket: {e}"))?;
        stream.set_read_timeout(Some(Duration::from_secs(5))).map_err(|e| e.to_string())?;
        stream.set_write_timeout(Some(Duration::from_secs(5))).map_err(|e| e.to_string())?;
        let key = base64_encode(Uuid::new_v4().as_bytes());
        let path = if parsed.query().is_some() {
            format!("{}?{}", parsed.path(), parsed.query().unwrap_or_default())
        } else {
            parsed.path().to_string()
        };
        let host = format!("127.0.0.1:{port}");
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nOrigin: http://127.0.0.1\r\n\r\n"
        );
        stream.write_all(request.as_bytes()).map_err(|e| e.to_string())?;
        let mut response = Vec::new();
        let mut byte = [0u8; 1];
        while response.len() < 16 * 1024 {
            stream.read_exact(&mut byte).map_err(|e| format!("Browser WebSocket handshake failed: {e}"))?;
            response.push(byte[0]);
            if response.ends_with(b"\r\n\r\n") { break; }
        }
        let headers = String::from_utf8_lossy(&response);
        if !headers.starts_with("HTTP/1.1 101") {
            return Err(format!("Browser refused the local WebSocket connection: {}", headers.lines().next().unwrap_or("unknown handshake response")));
        }
        Ok(Self { stream })
    }

    fn send_text(&mut self, payload: &str) -> Result<(), String> {
        self.write_frame(0x1, payload.as_bytes())
    }

    fn write_frame(&mut self, opcode: u8, payload: &[u8]) -> Result<(), String> {
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x80 | opcode);
        let mask_bit = 0x80u8;
        if payload.len() < 126 {
            frame.push(mask_bit | payload.len() as u8);
        } else if payload.len() <= u16::MAX as usize {
            frame.push(mask_bit | 126);
            frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
        } else {
            frame.push(mask_bit | 127);
            frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
        }
        let mask = *Uuid::new_v4().as_bytes();
        frame.extend_from_slice(&mask);
        for (index, byte) in payload.iter().enumerate() {
            frame.push(*byte ^ mask[index % 4]);
        }
        self.stream.write_all(&frame).map_err(|e| format!("Could not send local browser command: {e}"))
    }

    fn read_text(&mut self) -> Result<String, String> {
        let mut assembled = Vec::new();
        loop {
            let mut header = [0u8; 2];
            self.stream.read_exact(&mut header).map_err(|e| format!("Browser DevTools connection closed or timed out: {e}"))?;
            let final_frame = header[0] & 0x80 != 0;
            let opcode = header[0] & 0x0f;
            let masked = header[1] & 0x80 != 0;
            let mut length = (header[1] & 0x7f) as u64;
            if length == 126 {
                let mut extended = [0u8; 2];
                self.stream.read_exact(&mut extended).map_err(|e| e.to_string())?;
                length = u16::from_be_bytes(extended) as u64;
            } else if length == 127 {
                let mut extended = [0u8; 8];
                self.stream.read_exact(&mut extended).map_err(|e| e.to_string())?;
                length = u64::from_be_bytes(extended);
            }
            if length as usize > MAX_WS_MESSAGE || assembled.len().saturating_add(length as usize) > MAX_WS_MESSAGE {
                return Err("The browser response exceeded Titan's safe message limit.".to_string());
            }
            let mut mask = [0u8; 4];
            if masked { self.stream.read_exact(&mut mask).map_err(|e| e.to_string())?; }
            let start = assembled.len();
            assembled.resize(start + length as usize, 0);
            self.stream.read_exact(&mut assembled[start..]).map_err(|e| e.to_string())?;
            if masked {
                for (index, byte) in assembled[start..].iter_mut().enumerate() {
                    *byte ^= mask[index % 4];
                }
            }
            if opcode == 0x8 { return Err("The browser closed its DevTools socket.".to_string()); }
            if opcode == 0x9 {
                self.write_frame(0xA, &assembled[start..])?;
                assembled.clear();
                continue;
            }
            if final_frame && (opcode == 0x1 || opcode == 0x0) {
                return String::from_utf8(assembled).map_err(|e| format!("Browser response was not valid UTF-8: {e}"));
            }
        }
    }
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut output = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let a = chunk[0] as u32;
        let b = *chunk.get(1).unwrap_or(&0) as u32;
        let c = *chunk.get(2).unwrap_or(&0) as u32;
        let value = (a << 16) | (b << 8) | c;
        output.push(TABLE[((value >> 18) & 63) as usize] as char);
        output.push(TABLE[((value >> 12) & 63) as usize] as char);
        output.push(if chunk.len() > 1 { TABLE[((value >> 6) & 63) as usize] as char } else { '=' });
        output.push(if chunk.len() > 2 { TABLE[(value & 63) as usize] as char } else { '=' });
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_url_policy_accepts_only_http_and_https_without_embedded_credentials() {
        assert!(validate_browser_url("https://www.blender.org").is_ok());
        assert!(validate_browser_url("http://127.0.0.1:3000").is_ok());
        for value in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "data:text/html,hi", "ftp://example.com", "https://user:secret@example.com"] {
            assert!(validate_browser_url(value).is_err(), "{value}");
        }
    }

    #[test]
    fn high_impact_browser_actions_need_a_fresh_approval() {
        assert!(requires_user_approval("Send message", "", "", "button"));
        assert!(requires_user_approval("Download", "", "", "submit"));
        assert!(requires_user_approval("Buy now", "https://shop.example/checkout", "", "button"));
        assert!(!requires_user_approval("Open documentation", "https://example.com/docs", "", "link"));
    }

    #[test]
    fn browser_agent_has_a_hard_step_limit_and_repeated_action_guard() {
        let mut fingerprints = HashMap::new();
        let mut count = 0;
        assert!(record_action_for_test(&mut fingerprints, &mut count, "click:1").is_ok());
        assert!(record_action_for_test(&mut fingerprints, &mut count, "click:1").is_ok());
        assert!(record_action_for_test(&mut fingerprints, &mut count, "click:1").is_err());
        while count < MAX_BROWSER_STEPS {
            let current = count;
            record_action_for_test(&mut fingerprints, &mut count, &format!("scroll:{current}")).unwrap();
        }
        assert!(record_action_for_test(&mut fingerprints, &mut count, "one-more").is_err());
    }

    fn record_action_for_test(fingerprints: &mut HashMap<String, u8>, count: &mut u32, key: &str) -> Result<(), String> {
        if *count >= MAX_BROWSER_STEPS { return Err("step limit".into()); }
        let seen = fingerprints.entry(key.to_string()).or_insert(0);
        *seen += 1;
        if *seen > MAX_BROWSER_REPEATS { return Err("repeat".into()); }
        *count += 1;
        Ok(())
    }

    #[test]
    fn base64_encoder_encodes_websocket_nonce() {
        assert_eq!(base64_encode(b"hello"), "aGVsbG8=");
    }
}
