#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tokio::process::{Child, Command};
use tokio::sync::RwLock;
use tauri::State;

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

struct SingBoxRuntime {
    child: Option<Child>,
    config_path: PathBuf,
}

impl SingBoxRuntime {
    fn new(config_path: PathBuf) -> Self {
        Self {
            child: None,
            config_path,
        }
    }

    async fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
    }

    async fn start(&mut self, config_json: String) -> Result<(), String> {
        self.stop().await;
        if let Some(parent) = self.config_path.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| e.to_string())?;
        }
        tokio::fs::write(&self.config_path, config_json)
            .await
            .map_err(|e| e.to_string())?;

        let binary = if cfg!(target_os = "windows") {
            "sing-box.exe"
        } else {
            "sing-box"
        };

        let child = Command::new(binary)
            .args(["run", "-c"])
            .arg(&self.config_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("无法启动 {}：{e}", binary))?;

        self.child = Some(child);
        Ok(())
    }
}

struct AppState {
    runtime: Arc<RwLock<SingBoxRuntime>>,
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
async fn apply_chain_config(
    config_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.runtime.write().await.start(config_json).await
}

#[tauri::command]
async fn disconnect_core(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.write().await.stop().await;
    Ok(())
}

/// 桌面端原生拉取订阅，不受浏览器 CORS 限制，支持可选跳过自签名证书校验
#[tauri::command]
async fn fetch_subscription(url: String, allow_insecure: bool) -> Result<String, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("仅支持 http:// 或 https:// 协议的订阅链接".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("sing-box/1.10 RelayBox/0.1")
        .danger_accept_invalid_certs(allow_insecure)
        .build()
        .map_err(|e| format!("创建网络客户端失败：{e}"))?;

    let resp = client
        .get(trimmed)
        .send()
        .await
        .map_err(|e| format!("拉取订阅失败：{e}"))?;

    if !resp.status().is_success() {
        return Err(format!("订阅服务器返回异常状态：HTTP {}", resp.status()));
    }

    resp.text()
        .await
        .map_err(|e| format!("读取响应内容失败：{e}"))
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
    let runtime = Arc::new(RwLock::new(SingBoxRuntime::new(PathBuf::from(
        "config.active.json",
    ))));

    tauri::Builder::default()
        .manage(AppState { runtime })
        .invoke_handler(tauri::generate_handler![
            apply_chain_config,
            disconnect_core,
            fetch_subscription,
            check_github_release,
            open_external_url
        ])
        .run(tauri::generate_context!())
        .expect("启动 RelayBox 桌面端失败");
}
