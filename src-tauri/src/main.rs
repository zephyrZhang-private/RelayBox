#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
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

fn main() {
    let runtime = Arc::new(RwLock::new(SingBoxRuntime::new(PathBuf::from(
        "config.active.json",
    ))));

    tauri::Builder::default()
        .manage(AppState { runtime })
        .invoke_handler(tauri::generate_handler![
            apply_chain_config,
            disconnect_core
        ])
        .run(tauri::generate_context!())
        .expect("启动 RelayBox 桌面端失败");
}
