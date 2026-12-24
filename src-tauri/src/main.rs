#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, RunEvent, State};
use tokio::io::AsyncReadExt;
use tokio::net::TcpStream;
use tokio::process::{Child, Command};
use tokio::sync::RwLock;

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
    system_proxy_enabled: bool,
    mixed_port: Option<u16>,
}

impl SingBoxRuntime {
    fn new() -> Self {
        Self {
            child: None,
            system_proxy_enabled: false,
            mixed_port: None,
        }
    }

    async fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
        if self.system_proxy_enabled {
            clear_os_system_proxy();
            self.system_proxy_enabled = false;
        }
        self.mixed_port = None;
    }

    fn is_running(&mut self) -> bool {
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => return true,
                _ => {
                    self.child = None;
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
        self.stop().await;
        ensure_executable(binary);

        tokio::fs::write(config_path, config_json)
            .await
            .map_err(|e| format!("写入配置文件失败：{e}"))?;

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

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("无法启动 {}：{e}", binary.display()))?;

        // Wait briefly to catch immediate config / bind errors from sing-box
        tokio::time::sleep(Duration::from_millis(450)).await;
        if let Ok(Some(status)) = child.try_wait() {
            let mut err_buf = String::new();
            if let Some(mut stderr) = child.stderr.take() {
                let _ = stderr.read_to_string(&mut err_buf).await;
            }
            let detail = err_buf.trim();
            if detail.is_empty() {
                return Err(format!("sing-box 启动后立即退出（状态码 {}）", status));
            }
            return Err(format!("sing-box 启动失败：{detail}"));
        }

        if enable_system_proxy {
            if let Err(err) = set_os_system_proxy(mixed_port) {
                let _ = child.kill().await;
                let _ = child.wait().await;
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

    state
        .runtime
        .write()
        .await
        .start(&binary, &config_path, &config_json, port, sys_proxy)
        .await
}

#[tauri::command]
async fn disconnect_core(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.write().await.stop().await;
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

fn main() {
    let runtime = Arc::new(RwLock::new(SingBoxRuntime::new()));

    let app = tauri::Builder::default()
        .manage(AppState { runtime })
        .invoke_handler(tauri::generate_handler![
            get_core_status,
            apply_chain_config,
            disconnect_core,
            probe_node_tcp,
            fetch_subscription,
            check_github_release,
            open_external_url
        ])
        .build(tauri::generate_context!())
        .expect("构建 RelayBox 桌面端失败");

    app.run(|_app_handle, event| {
        if let RunEvent::Exit = event {
            // Always restore OS system proxy when closing the desktop app
            clear_os_system_proxy();
        }
    });
}
