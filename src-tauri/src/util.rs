use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Emitter;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPayload {
    pub at_ms: u64,
    pub kind: String,
    pub message: String,
    pub level: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn activity(
    app: &tauri::AppHandle,
    kind: &str,
    message: impl Into<String>,
    level: &str,
    detail: Option<String>,
) {
    let payload = ActivityPayload {
        at_ms: now_ms(),
        kind: kind.to_string(),
        message: message.into(),
        level: level.to_string(),
        detail,
    };
    let _ = app.emit("rdrive://activity", payload);
}

#[cfg(windows)]
pub fn hide_console(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000);
}

#[cfg(not(windows))]
pub fn hide_console(_command: &mut Command) {}

pub fn run_command(program: &str, args: &[&str]) -> Result<(bool, String), String> {
    let mut command = Command::new(program);
    command.args(args);
    hide_console(&mut command);
    match command.output() {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).to_string();
            let error = String::from_utf8_lossy(&output.stderr).to_string();
            let trimmed_error = error.trim();
            if !trimmed_error.is_empty() {
                if !text.trim().is_empty() {
                    text.push('\n');
                }
                text.push_str(trimmed_error);
            }
            Ok((output.status.success(), text.trim().to_string()))
        }
        Err(error) => Err(error.to_string()),
    }
}

pub fn local_ips() -> Vec<String> {
    let mut addresses: Vec<String> = Vec::new();

    if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("192.168.255.255:9").is_ok() {
            if let Ok(local) = socket.local_addr() {
                let ip = local.ip().to_string();
                if !ip.starts_with("127.") && ip != "0.0.0.0" {
                    addresses.push(ip);
                }
            }
        }
    }

    if addresses.is_empty() {
        if let Ok((_, text)) = run_command("ipconfig.exe", &[]) {
            for line in text.lines() {
                if !line.contains("IPv4") {
                    continue;
                }
                if let Some((_, value)) = line.rsplit_once(':') {
                    let candidate = value.trim();
                    if candidate.parse::<std::net::Ipv4Addr>().is_ok() && !candidate.starts_with("127.") {
                        addresses.push(candidate.to_string());
                    }
                }
            }
        }
    }

    if addresses.is_empty() {
        addresses.push("127.0.0.1".to_string());
    }
    addresses.sort();
    addresses.dedup();
    addresses
}

pub fn hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "PC".to_string())
}
