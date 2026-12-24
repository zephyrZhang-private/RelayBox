#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::process::{Child, Command};
use tokio::sync::RwLock;
use tauri::State;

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

/// 桌面端原生拉取订阅，不受浏览器 CORS 限制，支持可选跳过自签名证书校验（仅纯 IP / 自建订阅使用）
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

fn main() {
    let runtime = Arc::new(RwLock::new(SingBoxRuntime::new(PathBuf::from(
        "config.active.json",
    ))));

    tauri::Builder::default()
        .manage(AppState { runtime })
        .invoke_handler(tauri::generate_handler![
            apply_chain_config,
            disconnect_core,
            fetch_subscription
        ])
        .run(tauri::generate_context!())
        .expect("启动 RelayBox 桌面端失败");
}
