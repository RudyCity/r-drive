use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Emitter;

pub use crate::proc::run_command;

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
