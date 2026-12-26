#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::{HashSet, VecDeque};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::{Child, Command};
use tokio::sync::{RwLock, Semaphore};

static PROBE_SEQ: AtomicU32 = AtomicU32::new(1);
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn singbox_filename() -> &'static str {
    if cfg!(target_os = "windows") {
        "sing-box.exe"
    } else {
        "sing-box"
    }
}

fn find_singbox_binary(app: &AppHandle) -> Option<PathBuf> {
    let bin = singbox_filename();
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join(bin));
        candidates.push(res_dir.join(bin));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(dir) = exe_path.parent() {
            candidates.push(dir.join(bin));
            candidates.push(dir.join("resources").join(bin));
        }
    }

    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir.join("bin").join(bin));
        candidates.push(data_dir.join(bin));
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(bin));
    }

    for path in candidates {
        if path.is_file() {
            return Some(path);
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

fn ensure_executable(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            let mode = perms.mode();
            if mode & 0o111 == 0 {
                perms.set_mode(mode | 0o755);
                let _ = std::fs::set_permissions(path, perms);
            }
        }
    }
    #[cfg(not(unix))]
    let _ = path;
}

fn get_app_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录：{e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建应用数据目录：{e}"))?;
    Ok(dir.join("config.active.json"))
}

fn read_singbox_version(path: &Path) -> Option<String> {
    let mut cmd = std::process::Command::new(path);
    cmd.arg("version")
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string())
}

#[cfg(target_os = "windows")]
#[link(name = "wininet")]
extern "system" {
    fn InternetSetOptionW(
        h_internet: *mut std::ffi::c_void,
        dw_option: u32,
        lp_buffer: *mut std::ffi::c_void,
        dw_buffer_length: u32,
    ) -> i32;
}

#[cfg(target_os = "windows")]
fn notify_windows_proxy_changed() {
    const INTERNET_OPTION_REFRESH: u32 = 37;
    const INTERNET_OPTION_SETTINGS_CHANGED: u32 = 39;
    unsafe {
        let _ = InternetSetOptionW(
            std::ptr::null_mut(),
            INTERNET_OPTION_SETTINGS_CHANGED,
            std::ptr::null_mut(),
            0,
        );
        let _ = InternetSetOptionW(
            std::ptr::null_mut(),
            INTERNET_OPTION_REFRESH,
            std::ptr::null_mut(),
            0,
        );
    }
}

#[cfg(target_os = "windows")]
fn set_os_system_proxy(port: u16) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let reg_key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    let server = format!("127.0.0.1:{}", port);
    let bypass = "localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.2*;172.30.*;172.31.*;192.168.*;<local>";

    for args in [
        vec!["add", reg_key, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "1", "/f"],
        vec!["add", reg_key, "/v", "ProxyServer", "/t", "REG_SZ", "/d", &server, "/f"],
        vec!["add", reg_key, "/v", "ProxyOverride", "/t", "REG_SZ", "/d", bypass, "/f"],
    ] {
        let status = std::process::Command::new("reg")
            .args(&args)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("无法设置 Windows 系统代理：{e}"))?;
        if !status.success() {
            return Err("写入 Windows 系统代理注册表失败".into());
        }
    }
    notify_windows_proxy_changed();
    Ok(())
}

#[cfg(target_os = "windows")]
fn clear_os_system_proxy() {
    use std::os::windows::process::CommandExt;
    let reg_key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    let _ = std::process::Command::new("reg")
        .args(["add", reg_key, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "0", "/f"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    notify_windows_proxy_changed();
}

#[cfg(target_os = "macos")]
fn macos_network_services() -> Vec<String> {
    let out = std::process::Command::new("networksetup")
        .arg("-listallnetworkservices")
        .output();
    let Ok(output) = out else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .skip(1)
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('*'))
        .map(|l| l.to_string())
        .collect()
}

#[cfg(target_os = "macos")]
fn set_os_system_proxy(port: u16) -> Result<(), String> {
    let services = macos_network_services();
    if services.is_empty() {
        return Err("未检测到可用的 macOS 网络服务".into());
    }
    let port_str = port.to_string();
    let mut configured = 0usize;
    for svc in services {
        let _ = std::process::Command::new("networksetup")
            .args(["-setwebproxy", &svc, "127.0.0.1", &port_str])
            .status();
        let _ = std::process::Command::new("networksetup")
            .args(["-setsecurewebproxy", &svc, "127.0.0.1", &port_str])
            .status();
        let _ = std::process::Command::new("networksetup")
            .args(["-setsocksfirewallproxy", &svc, "127.0.0.1", &port_str])
            .status();
        let _ = std::process::Command::new("networksetup")
            .args([
                "-setproxybypassdomains",
                &svc,
                "localhost",
                "127.0.0.1",
                "*.local",
                "10.0.0.0/8",
                "172.16.0.0/12",
                "192.168.0.0/16",
            ])
            .status();
        configured += 1;
    }
    if configured == 0 {
        return Err("设置 macOS 系统代理失败".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn clear_os_system_proxy() {
    for svc in macos_network_services() {
        let _ = std::process::Command::new("networksetup")
            .args(["-setwebproxystate", &svc, "off"])
            .status();
        let _ = std::process::Command::new("networksetup")
            .args(["-setsecurewebproxystate", &svc, "off"])
            .status();
        let _ = std::process::Command::new("networksetup")
            .args(["-setsocksfirewallproxystate", &svc, "off"])
            .status();
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn set_os_system_proxy(_port: u16) -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn clear_os_system_proxy() {}

struct SingBoxRuntime {
    child: Option<Child>,
    active_pid: Arc<AtomicU32>,
    system_proxy_enabled: bool,
    mixed_port: Option<u16>,
    recent_logs: Arc<RwLock<Vec<String>>>,
}

impl SingBoxRuntime {
    fn new(active_pid: Arc<AtomicU32>) -> Self {
        Self {
            child: None,
            active_pid,
            system_proxy_enabled: false,
            mixed_port: None,
            recent_logs: Arc::new(RwLock::new(Vec::new())),
        }
    }

    fn clear_proxy_if_enabled(&mut self) {
        if self.system_proxy_enabled {
            clear_os_system_proxy();
            self.system_proxy_enabled = false;
        }
    }

    async fn stop(&mut self, clear_proxy: bool) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
        self.active_pid.store(0, Ordering::SeqCst);
        if clear_proxy {
            self.clear_proxy_if_enabled();
        }
        self.mixed_port = None;
    }

    fn is_running(&mut self) -> bool {
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => return true,
                _ => {
                    self.child = None;
                    self.active_pid.store(0, Ordering::SeqCst);
                    self.clear_proxy_if_enabled();
                    self.mixed_port = None;
                    return false;
                }
            }
        }
        false
    }

    async fn start(
        &mut self,
        binary: &Path,
        config_path: &Path,
        config_json: &str,
        mixed_port: u16,
        enable_system_proxy: bool,
    ) -> Result<(), String> {
        self.stop(!enable_system_proxy).await;
        ensure_executable(binary);

        if let Err(e) = tokio::fs::write(config_path, config_json).await {
            self.clear_proxy_if_enabled();
            return Err(format!("写入配置文件失败：{e}"));
        }

        let mut cmd = Command::new(binary);
        if let Some(config_dir) = config_path.parent() {
            cmd.current_dir(config_dir);
        }
        cmd.args(["run", "-c"])
            .arg(config_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.clear_proxy_if_enabled();
                return Err(format!("无法启动 {}：{e}", binary.display()));
            }
        };
        if let Some(pid) = child.id() {
            self.active_pid.store(pid, Ordering::SeqCst);
        }

        // Reset and stream stdout/stderr into the rolling runtime log buffer
        {
            let mut guard = self.recent_logs.write().await;
            guard.clear();
        }
        let log_buf_out = self.recent_logs.clone();
        if let Some(stdout) = child.stdout.take() {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let mut guard = log_buf_out.write().await;
                    if guard.len() >= 120 {
                        guard.remove(0);
                    }
                    guard.push(line);
                }
            });
        }
        let log_buf_err = self.recent_logs.clone();
        if let Some(stderr) = child.stderr.take() {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let mut guard = log_buf_err.write().await;
                    if guard.len() >= 120 {
                        guard.remove(0);
                    }
                    guard.push(line);
                }
            });
        }

        // Wait briefly to catch immediate config / bind errors from sing-box
        tokio::time::sleep(Duration::from_millis(600)).await;
        if let Ok(Some(status)) = child.try_wait() {
            self.active_pid.store(0, Ordering::SeqCst);
            self.clear_proxy_if_enabled();
            tokio::time::sleep(Duration::from_millis(60)).await;
            let detail = self.recent_logs.read().await.join("\n").trim().to_string();
            if detail.is_empty() {
                return Err(format!("sing-box 启动后立即退出（状态码 {}）", status));
            }
            return Err(format!("sing-box 启动失败：{detail}"));
        }

        if enable_system_proxy {
            if let Err(err) = set_os_system_proxy(mixed_port) {
                let _ = child.kill().await;
                let _ = child.wait().await;
                self.active_pid.store(0, Ordering::SeqCst);
                self.clear_proxy_if_enabled();
                return Err(err);
            }
            self.system_proxy_enabled = true;
        }

        self.child = Some(child);
        self.mixed_port = Some(mixed_port);
        Ok(())
    }
}

struct AppState {
    runtime: Arc<RwLock<SingBoxRuntime>>,
}

#[derive(Serialize)]
struct CoreStatus {
    installed: bool,
    path: Option<String>,
    version: Option<String>,
    running: bool,
    system_proxy_enabled: bool,
    mixed_port: Option<u16>,
    expected_bin_dir: Option<String>,
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    published_at: Option<String>,
    assets: Vec<GithubAsset>,
}

#[derive(Serialize)]
struct ReleaseCheckResult {
    current_version: String,
    latest_version: String,
    has_update: bool,
    release_url: String,
    download_url: Option<String>,
    asset_name: Option<String>,
    notes: Option<String>,
    published_at: Option<String>,
}

fn is_valid_repo(repo: &str) -> bool {
    let parts: Vec<&str> = repo.split('/').collect();
    if parts.len() != 2 {
        return false;
    }
    parts.iter().all(|p| {
        !p.is_empty()
            && p.len() <= 100
            && p.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    })
}

fn parse_semver(v: &str) -> Vec<u64> {
    v.trim_start_matches(['v', 'V'])
        .split('.')
        .map(|s| {
            s.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<u64>()
                .unwrap_or(0)
        })
        .collect()
}

fn is_newer(latest: &str, current: &str) -> bool {
    let a = parse_semver(latest);
    let b = parse_semver(current);
    let max_len = a.len().max(b.len());
    for i in 0..max_len {
        let av = *a.get(i).unwrap_or(&0);
        let bv = *b.get(i).unwrap_or(&0);
        if av != bv {
            return av > bv;
        }
    }
    false
}

#[tauri::command]
async fn get_core_status(app: AppHandle, state: State<'_, AppState>) -> Result<CoreStatus, String> {
    let binary = find_singbox_binary(&app);
    let expected_bin_dir = app
        .path()
        .app_data_dir()
        .ok()
        .map(|p| p.join("bin").display().to_string());
    let mut rt = state.runtime.write().await;
    let running = rt.is_running();

    Ok(CoreStatus {
        installed: binary.is_some(),
        version: binary.as_deref().and_then(read_singbox_version),
        path: binary.map(|p| p.display().to_string()),
        running,
        system_proxy_enabled: rt.system_proxy_enabled && running,
        mixed_port: rt.mixed_port,
        expected_bin_dir,
    })
}

fn find_bundled_rule_set(app: &AppHandle, filename: &str) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join(filename));
        candidates.push(res_dir.join(filename));
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(dir) = exe_path.parent() {
            candidates.push(dir.join("resources").join(filename));
            candidates.push(dir.join(filename));
        }
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir.join("rule_sets").join(filename));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn rewrite_bundled_rule_sets(app: &AppHandle, config_json: &str) -> String {
    let Ok(mut val) = serde_json::from_str::<serde_json::Value>(config_json) else {
        return config_json.to_string();
    };
    let Ok(data_dir) = app.path().app_data_dir() else {
        return config_json.to_string();
    };
    let rs_dir = data_dir.join("rule_sets");
    let Some(rule_sets) = val
        .get_mut("route")
        .and_then(|r| r.get_mut("rule_set"))
        .and_then(|rs| rs.as_array_mut())
    else {
        return config_json.to_string();
    };

    let mut changed = false;
    for entry in rule_sets.iter_mut() {
        let Some(tag) = entry.get("tag").and_then(|t| t.as_str()).map(|s| s.to_string()) else {
            continue;
        };
        if !tag
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            continue;
        }
        let filename = format!("{tag}.srs");
        let Some(src_path) = find_bundled_rule_set(app, &filename) else {
            continue;
        };
        let target_path = rs_dir.join(&filename);
        let local_path = if src_path == target_path {
            target_path
        } else if std::fs::create_dir_all(&rs_dir).is_ok()
            && std::fs::copy(&src_path, &target_path).is_ok()
        {
            target_path
        } else {
            src_path
        };

        *entry = serde_json::json!({
            "tag": tag,
            "type": "local",
            "format": "binary",
            "path": local_path.to_string_lossy().to_string(),
        });
        changed = true;
    }

    if changed {
        serde_json::to_string_pretty(&val).unwrap_or_else(|_| config_json.to_string())
    } else {
        config_json.to_string()
    }
}

#[tauri::command]
async fn apply_chain_config(
    config_json: String,
    mixed_port: Option<u16>,
    enable_system_proxy: Option<bool>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let binary = find_singbox_binary(&app).ok_or_else(|| {
        let bin_hint = app
            .path()
            .app_data_dir()
            .ok()
            .map(|p| p.join("bin").join(singbox_filename()).display().to_string())
            .unwrap_or_else(|| singbox_filename().to_string());
        format!(
            "未检测到 {} 内核。请确认安装包已包含内核，或手动将 {} 放到程序目录 / {}",
            singbox_filename(),
            singbox_filename(),
            bin_hint
        )
    })?;

    let config_path = get_app_config_path(&app)?;
    let port = mixed_port.unwrap_or(10808);
    let sys_proxy = enable_system_proxy.unwrap_or(true);
    let resolved_config = rewrite_bundled_rule_sets(&app, &config_json);

    state
        .runtime
        .write()
        .await
        .start(&binary, &config_path, &resolved_config, port, sys_proxy)
        .await
}

#[tauri::command]
async fn disconnect_core(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.write().await.stop(true).await;
    Ok(())
}

/// 真实 TCP 握手测速：返回连接到 server:port 的毫秒数
#[tauri::command]
async fn probe_node_tcp(
    server: String,
    port: u16,
    timeout_ms: Option<u64>,
) -> Result<u64, String> {
    let host = server.trim();
    if host.is_empty() || port == 0 {
        return Err("节点地址或端口无效".into());
    }
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3500).clamp(500, 15000));
    let start = Instant::now();
    let result = tokio::time::timeout(timeout, TcpStream::connect((host, port))).await;
    match result {
        Ok(Ok(_stream)) => Ok(start.elapsed().as_millis().max(1) as u64),
        Ok(Err(e)) => Err(format!("连接失败：{e}")),
        Err(_) => Err(format!("连接超时（>{}ms）", timeout.as_millis())),
    }
}

#[derive(Serialize)]
struct SubscriptionFetchResponse {
    body: String,
    userinfo: Option<String>,
    profile_title: Option<String>,
    update_interval_hours: Option<u32>,
    content_disposition: Option<String>,
    final_url: String,
    status_code: u16,
}

/// 桌面端原生拉取订阅，不受浏览器 CORS 限制，完整保留响应头（如 Subscription-Userinfo）
#[tauri::command]
async fn fetch_subscription(
    url: String,
    allow_insecure: bool,
) -> Result<SubscriptionFetchResponse, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("仅支持 http:// 或 https:// 协议的订阅链接".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("sing-box/1.11.15 RelayBox/0.1")
        .danger_accept_invalid_certs(allow_insecure)
        .build()
        .map_err(|e| format!("创建网络客户端失败：{e}"))?;

    let resp = client
        .get(trimmed)
        .header("Accept", "*/*")
        .send()
        .await
        .map_err(|e| format!("拉取订阅失败：{e}"))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(format!("订阅服务器返回异常状态：HTTP {}", status));
    }

    let final_url = resp.url().to_string();
    let headers = resp.headers();
    let read_header = |name: &str| -> Option<String> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };

    let userinfo = read_header("subscription-userinfo");
    let profile_title = read_header("profile-title");
    let update_interval_hours = read_header("profile-update-interval")
        .and_then(|s| s.parse::<u32>().ok())
        .filter(|h| *h > 0 && *h <= 720);
    let content_disposition = read_header("content-disposition");

    let body = resp
        .text()
        .await
        .map_err(|e| format!("读取响应内容失败：{e}"))?;

    Ok(SubscriptionFetchResponse {
        body,
        userinfo,
        profile_title,
        update_interval_hours,
        content_disposition,
        final_url,
        status_code: status.as_u16(),
    })
}

/// 免私钥方案：直接查询 GitHub Releases API 检查最新版本并返回下载链接
#[tauri::command]
async fn check_github_release(repo: String) -> Result<ReleaseCheckResult, String> {
    let trimmed = repo.trim().trim_matches('/');
    if !is_valid_repo(trimmed) {
        return Err("仓库格式无效，请填写 用户名/仓库名（例如 yourname/RelayBox）".into());
    }

    let url = format!("https://api.github.com/repos/{}/releases/latest", trimmed);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("RelayBox-Desktop/0.1")
        .build()
        .map_err(|e| format!("创建请求客户端失败：{e}"))?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("请求 GitHub Releases 失败：{e}"))?;

    if !resp.status().is_success() {
        return Err(format!("未找到可用 Release（HTTP {}）", resp.status()));
    }

    let release: GithubRelease = resp
        .json()
        .await
        .map_err(|e| format!("解析 Release 信息失败：{e}"))?;

    let preferred_asset = if cfg!(target_os = "windows") {
        release
            .assets
            .iter()
            .find(|a| a.name.ends_with(".exe"))
            .or_else(|| release.assets.iter().find(|a| a.name.ends_with(".msi")))
    } else if cfg!(target_os = "macos") {
        release.assets.iter().find(|a| a.name.ends_with(".dmg"))
    } else {
        release.assets.first()
    };

    let has_update = is_newer(&release.tag_name, APP_VERSION);

    Ok(ReleaseCheckResult {
        current_version: APP_VERSION.to_string(),
        latest_version: release.tag_name,
        has_update,
        release_url: release.html_url,
        download_url: preferred_asset.map(|a| a.browser_download_url.clone()),
        asset_name: preferred_asset.map(|a| a.name.clone()),
        notes: release.body,
        published_at: release.published_at,
    })
}

/// 在系统默认浏览器中安全打开 https:// 下载链接
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("出于安全考虑，仅允许打开 https:// 链接".into());
    }

    #[cfg(target_os = "windows")]
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", trimmed])
        .spawn()
        .map_err(|e| format!("无法打开浏览器：{e}"))?;

    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("无法打开浏览器：{e}"))?;

    #[cfg(target_os = "linux")]
    std::process::Command::new("xdg-open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("无法打开浏览器：{e}"))?;

    Ok(())
}

#[derive(Serialize)]
struct ProxyTestResult {
    ok: bool,
    status_code: Option<u16>,
    latency_ms: u64,
    target_url: String,
}

#[tauri::command]
async fn get_core_logs(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let buf = {
        let rt = state.runtime.read().await;
        rt.recent_logs.clone()
    };
    let lines = buf.read().await.clone();
    Ok(lines)
}

#[tauri::command]
async fn test_proxy_port(port: u16, target_url: Option<String>) -> Result<ProxyTestResult, String> {
    let url = target_url
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
        .unwrap_or("https://cp.cloudflare.com/generate_204")
        .to_string();
    let proxy_url = format!("http://127.0.0.1:{port}");
    let proxy = reqwest::Proxy::all(&proxy_url)
        .map_err(|e| format!("构造本地代理地址失败：{e}"))?;
    let client = reqwest::Client::builder()
        .proxy(proxy)
        .timeout(Duration::from_secs(8))
        .user_agent("RelayBox-SelfCheck/0.1")
        .build()
        .map_err(|e| format!("创建测试客户端失败：{e}"))?;

    let started = Instant::now();
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("通过 {proxy_url} 访问 {url} 失败：{e}"))?;
    let latency_ms = started.elapsed().as_millis() as u64;
    let status = resp.status().as_u16();
    Ok(ProxyTestResult {
        ok: resp.status().is_success(),
        status_code: Some(status),
        latency_ms,
        target_url: url,
    })
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn pick_free_local_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("无法分配本地探测端口：{e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("无法读取本地探测端口：{e}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn strip_ansi_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' && chars.peek() == Some(&'[') {
            let _ = chars.next();
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
            continue;
        }
        out.push(ch);
    }
    out
}

fn is_diagnostic_line(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("error")
        || lower.contains("warn")
        || lower.contains("fatal")
        || lower.contains("fail")
        || lower.contains("timeout")
        || lower.contains("timed out")
        || lower.contains("deadline")
        || lower.contains("x509")
        || lower.contains("certificate")
        || lower.contains("crypto")
        || lower.contains("handshake")
        || lower.contains("alert")
        || lower.contains("refused")
        || lower.contains("reset")
        || lower.contains("eof")
        || lower.contains("unreachable")
        || lower.contains("no such host")
        || lower.contains("lookup")
        || lower.contains("permission")
        || lower.contains("denied")
        || lower.contains("invalid")
        || lower.contains("unsupported")
        || lower.contains("mismatch")
        || lower.contains("unauthorized")
        || lower.contains("rejected")
        || lower.contains("closed")
        || lower.contains("bad ")
        || lower.contains("no recent network activity")
        || lower.contains("application error")
}

fn extract_tag_error(lines: &VecDeque<String>, tag: &str) -> Option<String> {
    let needle = format!("[{tag}]");
    let mut fallback: Option<String> = None;
    for line in lines.iter().rev() {
        if !line.contains(&needle) {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        if (lower.contains("outbound connection to ")
            || lower.contains("outbound packet connection to "))
            && !lower.contains("error")
            && !lower.contains("fail")
        {
            continue;
        }
        let cleaned = line
            .split_once(&needle)
            .map(|(_, rest)| rest.trim().trim_start_matches(':').trim().to_string())
            .unwrap_or_else(|| line.clone());
        if cleaned.is_empty() {
            continue;
        }
        if is_diagnostic_line(line) {
            return Some(cleaned);
        }
        if fallback.is_none() {
            fallback = Some(cleaned);
        }
    }
    fallback
}

fn summarize_probe_stderr(lines: &VecDeque<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for line in lines.iter() {
        let trimmed = line.trim();
        if trimmed.is_empty() || !is_diagnostic_line(trimmed) {
            continue;
        }
        if seen.insert(trimmed.to_string()) {
            out.push(trimmed.to_string());
        }
    }
    if out.len() > 24 {
        let start = out.len() - 24;
        out = out.split_off(start);
    }
    if out.is_empty() {
        for line in lines.iter().rev().take(12).collect::<Vec<_>>().into_iter().rev() {
            let trimmed = line.trim();
            if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                out.push(trimmed.to_string());
            }
        }
    }
    out
}

fn join_stderr_lines(lines: &VecDeque<String>) -> String {
    lines.iter().map(String::as_str).collect::<Vec<_>>().join("\n")
}

#[derive(Deserialize)]
struct ProbeTarget {
    node_id: String,
    tag: String,
}

#[derive(Serialize)]
struct NodeDelayResult {
    node_id: String,
    ok: bool,
    latency_ms: Option<u64>,
    error: Option<String>,
}

#[derive(Serialize)]
struct ProbeBatchResponse {
    results: Vec<NodeDelayResult>,
    core_stderr: Vec<String>,
}

/// 通过独立的临时 sing-box 实例按各节点真实协议（含 Hysteria2 / TUIC / WireGuard 等 UDP 协议）探测延迟，
/// 不会影响当前正在运行的代理连接。
#[tauri::command]
async fn probe_nodes_delay(
    config_json: String,
    targets: Vec<ProbeTarget>,
    probe_url: Option<String>,
    timeout_ms: Option<u64>,
    concurrency: Option<usize>,
    app: AppHandle,
) -> Result<ProbeBatchResponse, String> {
    if targets.is_empty() {
        return Ok(ProbeBatchResponse {
            results: Vec::new(),
            core_stderr: Vec::new(),
        });
    }

    let binary = find_singbox_binary(&app)
        .ok_or_else(|| format!("未检测到 {} 内核，无法执行真实协议延迟测试", singbox_filename()))?;
    ensure_executable(&binary);

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录：{e}"))?;
    std::fs::create_dir_all(&data_dir).map_err(|e| format!("无法创建应用数据目录：{e}"))?;

    let api_port = pick_free_local_port()?;
    let mut cfg: serde_json::Value = serde_json::from_str(&config_json)
        .map_err(|e| format!("探测配置 JSON 无效：{e}"))?;
    if !cfg.get("experimental").map(|v| v.is_object()).unwrap_or(false) {
        cfg["experimental"] = serde_json::json!({});
    }
    if !cfg["experimental"].get("clash_api").map(|v| v.is_object()).unwrap_or(false) {
        cfg["experimental"]["clash_api"] = serde_json::json!({});
    }
    cfg["experimental"]["clash_api"]["external_controller"] =
        serde_json::Value::String(format!("127.0.0.1:{api_port}"));

    let seq = PROBE_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp_path = data_dir.join(format!("probe.temp.{seq}.json"));
    let final_json = serde_json::to_string(&cfg)
        .map_err(|e| format!("序列化探测配置失败：{e}"))?;
    tokio::fs::write(&temp_path, final_json)
        .await
        .map_err(|e| format!("写入临时探测配置失败：{e}"))?;

    let mut cmd = Command::new(&binary);
    cmd.current_dir(&data_dir)
        .args(["run", "-c"])
        .arg(&temp_path)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(format!("无法启动临时探测内核：{e}"));
        }
    };

    let stderr_lines = Arc::new(RwLock::new(VecDeque::<String>::with_capacity(240)));
    let stderr_writer = stderr_lines.clone();
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let clean = strip_ansi_codes(&line);
                if clean.trim().is_empty() {
                    continue;
                }
                let mut guard = stderr_writer.write().await;
                if guard.len() >= 240 {
                    guard.pop_front();
                }
                guard.push_back(clean);
            }
        });
    }

    let timeout_val = timeout_ms.unwrap_or(8000).clamp(1500, 20000);
    let max_conc = concurrency.unwrap_or(4).clamp(1, 16);
    let test_url = probe_url
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
        .unwrap_or("https://cp.cloudflare.com/generate_204")
        .to_string();

    let result: Result<ProbeBatchResponse, String> = async {
        // Never route local Clash API calls through the OS system proxy
        let api_client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_millis(timeout_val + 2500))
            .build()
            .map_err(|e| format!("创建探测请求客户端失败：{e}"))?;

        let version_url = format!("http://127.0.0.1:{api_port}/version");
        let mut ready = false;
        for _ in 0..35 {
            if let Ok(Some(status)) = child.try_wait() {
                tokio::time::sleep(Duration::from_millis(80)).await;
                let detail = join_stderr_lines(&*stderr_lines.read().await).trim().to_string();
                if detail.is_empty() {
                    return Err(format!("临时探测内核异常退出（状态码 {status}）"));
                }
                return Err(format!("临时探测内核启动失败：{detail}"));
            }
            if let Ok(resp) = api_client
                .get(&version_url)
                .timeout(Duration::from_millis(300))
                .send()
                .await
            {
                if resp.status().is_success() {
                    ready = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        if !ready {
            let detail = join_stderr_lines(&*stderr_lines.read().await).trim().to_string();
            return Err(if detail.is_empty() {
                "临时探测内核启动超时".into()
            } else {
                format!("临时探测内核启动超时：{detail}")
            });
        }

        let sem = Arc::new(Semaphore::new(max_conc));
        let url_encoded = percent_encode(&test_url);
        let mut handles = Vec::with_capacity(targets.len());

        for target in targets {
            let client = api_client.clone();
            let permit_sem = sem.clone();
            let err_buf = stderr_lines.clone();
            let raw_tag = target.tag.clone();
            let tag_encoded = percent_encode(&target.tag);
            let endpoint = format!(
                "http://127.0.0.1:{api_port}/proxies/{tag_encoded}/delay?timeout={timeout_val}&url={url_encoded}"
            );
            let node_id = target.node_id;

            handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return NodeDelayResult {
                        node_id,
                        ok: false,
                        latency_ms: None,
                        error: Some("并发调度已关闭".into()),
                    };
                };

                match client.get(&endpoint).send().await {
                    Ok(resp) if resp.status().is_success() => {
                        match resp.json::<serde_json::Value>().await {
                            Ok(val) => match val.get("delay").and_then(|d| d.as_u64()) {
                                Some(ms) if ms > 0 => NodeDelayResult {
                                    node_id,
                                    ok: true,
                                    latency_ms: Some(ms),
                                    error: None,
                                },
                                _ => NodeDelayResult {
                                    node_id,
                                    ok: false,
                                    latency_ms: None,
                                    error: Some("未返回有效延迟".into()),
                                },
                            },
                            Err(e) => NodeDelayResult {
                                node_id,
                                ok: false,
                                latency_ms: None,
                                error: Some(format!("解析探测结果失败：{e}")),
                            },
                        }
                    }
                    Ok(resp) => {
                        let status = resp.status();
                        let mut msg = resp
                            .json::<serde_json::Value>()
                            .await
                            .ok()
                            .and_then(|v| {
                                v.get("message")
                                    .and_then(|m| m.as_str())
                                    .map(|s| s.to_string())
                            })
                            .unwrap_or_else(|| format!("HTTP {status}"));
                        if msg.contains("An error occurred in the delay test") {
                            tokio::time::sleep(Duration::from_millis(50)).await;
                            let lines = err_buf.read().await;
                            if let Some(real_err) = extract_tag_error(&lines, &raw_tag) {
                                msg = real_err;
                            }
                        }
                        NodeDelayResult {
                            node_id,
                            ok: false,
                            latency_ms: None,
                            error: Some(msg),
                        }
                    }
                    Err(e) => NodeDelayResult {
                        node_id,
                        ok: false,
                        latency_ms: None,
                        error: Some(format!("探测超时或失败：{e}")),
                    },
                }
            }));
        }

        let mut results = Vec::with_capacity(handles.len());
        for h in handles {
            if let Ok(item) = h.await {
                results.push(item);
            }
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
        let core_stderr = {
            let lines = stderr_lines.read().await;
            summarize_probe_stderr(&lines)
        };
        Ok(ProbeBatchResponse {
            results,
            core_stderr,
        })
    }
    .await;

    let _ = child.kill().await;
    let _ = child.wait().await;
    let _ = tokio::fs::remove_file(&temp_path).await;
    result
}

#[derive(Serialize)]
struct ProxySpeedResult {
    ok: bool,
    bytes_downloaded: u64,
    duration_ms: u64,
    speed_mbps: f64,
    speed_mbs: f64,
    latency_ms: u64,
    target_url: String,
}

/// 通过当前已连接的本地代理端口执行真实下载测速（Mbps / MB/s），不切换节点、不重启内核。
#[tauri::command]
async fn test_proxy_speed(
    port: u16,
    target_url: Option<String>,
    max_bytes: Option<u64>,
    timeout_secs: Option<u64>,
) -> Result<ProxySpeedResult, String> {
    let url = target_url
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
        .unwrap_or("https://speed.cloudflare.com/__down?bytes=10000000")
        .to_string();
    let cap_bytes = max_bytes.unwrap_or(10_000_000).clamp(500_000, 50_000_000);
    let limit_dur = Duration::from_secs(timeout_secs.unwrap_or(12).clamp(5, 30));

    let proxy_url = format!("http://127.0.0.1:{port}");
    let proxy = reqwest::Proxy::all(&proxy_url)
        .map_err(|e| format!("构造本地代理地址失败：{e}"))?;
    let client = reqwest::Client::builder()
        .proxy(proxy)
        .timeout(limit_dur)
        .user_agent("RelayBox-SpeedTest/0.1")
        .build()
        .map_err(|e| format!("创建测速客户端失败：{e}"))?;

    let started = Instant::now();
    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("通过 {proxy_url} 连接测速服务器失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("测速服务器返回异常状态：HTTP {}", resp.status()));
    }
    let latency_ms = started.elapsed().as_millis() as u64;

    let dl_started = Instant::now();
    let mut downloaded: u64 = 0;
    while downloaded < cap_bytes && dl_started.elapsed() < limit_dur {
        match tokio::time::timeout(Duration::from_secs(6), resp.chunk()).await {
            Ok(Ok(Some(chunk))) => {
                downloaded += chunk.len() as u64;
            }
            Ok(Ok(None)) => break,
            Ok(Err(_)) => break,
            Err(_) => break,
        }
    }

    if downloaded == 0 {
        return Err("未能下载到测速数据，请检查当前链路是否畅通".into());
    }

    let duration_ms = dl_started.elapsed().as_millis().max(1) as u64;
    let secs = (duration_ms as f64) / 1000.0;
    let raw_mbs = (downloaded as f64) / (1024.0 * 1024.0) / secs;
    let raw_mbps = ((downloaded as f64) * 8.0) / 1_000_000.0 / secs;

    Ok(ProxySpeedResult {
        ok: true,
        bytes_downloaded: downloaded,
        duration_ms,
        speed_mbps: (raw_mbps * 100.0).round() / 100.0,
        speed_mbs: (raw_mbs * 100.0).round() / 100.0,
        latency_ms,
        target_url: url,
    })
}

/// 启动独立的临时单节点 sing-box 实例执行真实下载测速（Mbps / MB/s），不会中断当前正在运行的代理连接。
#[tauri::command]
async fn test_node_speed(
    config_json: String,
    target_url: Option<String>,
    max_bytes: Option<u64>,
    timeout_secs: Option<u64>,
    app: AppHandle,
) -> Result<ProxySpeedResult, String> {
    let binary = find_singbox_binary(&app)
        .ok_or_else(|| format!("未检测到 {} 内核，无法执行单节点下载测速", singbox_filename()))?;
    ensure_executable(&binary);

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录：{e}"))?;
    std::fs::create_dir_all(&data_dir).map_err(|e| format!("无法创建应用数据目录：{e}"))?;

    let local_port = pick_free_local_port()?;
    let mut cfg: serde_json::Value = serde_json::from_str(&config_json)
        .map_err(|e| format!("测速配置 JSON 无效：{e}"))?;
    if let Some(inbounds) = cfg.get_mut("inbounds").and_then(|v| v.as_array_mut()) {
        if let Some(first) = inbounds.get_mut(0).and_then(|v| v.as_object_mut()) {
            first.insert(
                "listen_port".to_string(),
                serde_json::Value::Number(serde_json::Number::from(local_port)),
            );
        }
    }

    let seq = PROBE_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp_path = data_dir.join(format!("speed.temp.{seq}.json"));
    let final_json = serde_json::to_string(&cfg)
        .map_err(|e| format!("序列化测速配置失败：{e}"))?;
    tokio::fs::write(&temp_path, final_json)
        .await
        .map_err(|e| format!("写入临时测速配置失败：{e}"))?;

    let mut cmd = Command::new(&binary);
    cmd.current_dir(&data_dir)
        .args(["run", "-c"])
        .arg(&temp_path)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(format!("无法启动临时测速内核：{e}"));
        }
    };

    let stderr_lines = Arc::new(RwLock::new(VecDeque::<String>::with_capacity(120)));
    let stderr_writer = stderr_lines.clone();
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let clean = strip_ansi_codes(&line);
                if clean.trim().is_empty() {
                    continue;
                }
                let mut guard = stderr_writer.write().await;
                if guard.len() >= 120 {
                    guard.pop_front();
                }
                guard.push_back(clean);
            }
        });
    }

    let result: Result<ProxySpeedResult, String> = async {
        let mut ready = false;
        let listen_addr = format!("127.0.0.1:{local_port}");
        for _ in 0..35 {
            if let Ok(Some(status)) = child.try_wait() {
                tokio::time::sleep(Duration::from_millis(80)).await;
                let detail = join_stderr_lines(&*stderr_lines.read().await).trim().to_string();
                return Err(if detail.is_empty() {
                    format!("临时测速内核异常退出（状态码 {status}）")
                } else {
                    format!("临时测速内核启动失败：{detail}")
                });
            }
            if let Ok(Ok(stream)) =
                tokio::time::timeout(Duration::from_millis(200), TcpStream::connect(&listen_addr))
                    .await
            {
                drop(stream);
                ready = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        if !ready {
            let detail = join_stderr_lines(&*stderr_lines.read().await).trim().to_string();
            return Err(if detail.is_empty() {
                "临时测速内核启动超时".into()
            } else {
                format!("临时测速内核启动超时：{detail}")
            });
        }

        let speed_res = test_proxy_speed(local_port, target_url, max_bytes, timeout_secs).await;
        if let Err(err) = speed_res {
            tokio::time::sleep(Duration::from_millis(80)).await;
            let diag = {
                let lines = stderr_lines.read().await;
                summarize_probe_stderr(&lines)
            };
            if diag.is_empty() {
                return Err(err);
            }
            let tail = diag[diag.len().saturating_sub(4)..].join("\n");
            return Err(format!("{err}\n{tail}"));
        }
        speed_res
    }
    .await;

    let _ = child.kill().await;
    let _ = child.wait().await;
    let _ = tokio::fs::remove_file(&temp_path).await;
    result
}

fn kill_pid_sync(pid: u32) {
    if pid == 0 {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let pid_str = pid.to_string();
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid_str])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(unix)]
    {
        let pid_str = pid.to_string();
        let _ = std::process::Command::new("kill")
            .args(["-9", &pid_str])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn main() {
    let active_pid = Arc::new(AtomicU32::new(0));
    let allow_exit = Arc::new(AtomicBool::new(false));
    let runtime = Arc::new(RwLock::new(SingBoxRuntime::new(active_pid.clone())));
    let allow_exit_for_window = allow_exit.clone();
    let allow_exit_for_menu = allow_exit.clone();

    let app = tauri::Builder::default()
        .manage(AppState { runtime })
        .setup(move |app| {
            let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 RelayBox", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("RelayBox")
                .show_menu_on_left_click(false)
                .on_menu_event(move |app_handle, event| match event.id().as_ref() {
                    "show" => show_main_window(app_handle),
                    "quit" => {
                        allow_exit_for_menu.store(true, Ordering::SeqCst);
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let tray = tray_builder.build(app)?;
            app.manage(tray);
            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if !allow_exit_for_window.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_core_status,
            get_core_logs,
            test_proxy_port,
            test_proxy_speed,
            test_node_speed,
            probe_nodes_delay,
            apply_chain_config,
            disconnect_core,
            probe_node_tcp,
            fetch_subscription,
            check_github_release,
            open_external_url
        ])
        .build(tauri::generate_context!())
        .expect("构建 RelayBox 桌面端失败");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            let pid = active_pid.swap(0, Ordering::SeqCst);
            kill_pid_sync(pid);
            // Always restore OS system proxy when closing the desktop app
            clear_os_system_proxy();
        }
    });
}
