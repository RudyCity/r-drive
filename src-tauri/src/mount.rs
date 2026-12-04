//! Pemasangan folder share sebagai drive Windows lewat redirector WebDAV.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::util::run_command;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MountRequest {
    pub drive: String,
    pub host: String,
    pub port: u16,
    pub token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnmountRequest {
    pub drive: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MountResult {
    pub ok: bool,
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drive: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unc: Option<String>,
}

impl MountResult {
    fn fail(code: &str, message: impl Into<String>) -> Self {
        Self {
            ok: false,
            code: code.to_string(),
            message: message.into(),
            drive: None,
            unc: None,
        }
    }

    fn done(drive: String, unc: String, message: impl Into<String>) -> Self {
        Self {
            ok: true,
            code: "OK".to_string(),
            message: message.into(),
            drive: Some(drive),
            unc: Some(unc),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MountRecord {
    pub drive: String,
    pub unc: String,
    pub state: String,
}

pub fn webclient_running() -> bool {
    match run_command("sc.exe", &["query", "WebClient"]) {
        Ok((success, text)) => success && text.to_uppercase().contains("RUNNING"),
        Err(_) => false,
    }
}

pub fn enable_webclient() -> MountResult {
    if webclient_running() {
        return MountResult::fail("ALREADY_RUNNING", "Layanan WebClient sudah berjalan.");
    }
    let script = "Start-Process -Verb RunAs -WindowStyle Hidden -Wait -FilePath net.exe -ArgumentList 'start WebClient'";
    let outcome = run_command(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ],
    );
    std::thread::sleep(Duration::from_millis(900));
    if webclient_running() {
        return MountResult {
            ok: true,
            code: "OK".to_string(),
            message: "Layanan WebClient berjalan. Ulangi pemasangan drive.".to_string(),
            drive: None,
            unc: None,
        };
    }
    let detail = outcome
        .map(|(_, text)| text)
        .unwrap_or_else(|error| error);
    MountResult::fail(
        "WEBCLIENT_FAILED",
        format!("Layanan belum berjalan. Izin admin mungkin ditolak. {detail}"),
    )
}

pub fn mount(request: MountRequest) -> MountResult {
    let drive = match normalize_drive(&request.drive) {
        Some(value) => value,
        None => return MountResult::fail("BAD_DRIVE", "Huruf drive tidak valid. Pakai D sampai Z."),
    };
    let host = request.host.trim().to_string();
    if !valid_host(&host) {
        return MountResult::fail("BAD_HOST", "Alamat PC tidak valid.");
    }
    if request.port < 1024 {
        return MountResult::fail("BAD_PORT", "Port minimal 1024.");
    }
    let token = request.token.trim().to_lowercase();
    if !valid_token(&token) {
        return MountResult::fail("BAD_TOKEN", "Token tidak valid. Salin ulang dari PC sumber.");
    }
    if !webclient_running() {
        return MountResult::fail(
            "WEBCLIENT_STOPPED",
            "Layanan WebDAV Windows (WebClient) belum berjalan. Nyalakan dulu.",
        );
    }

    let unc = format!("\\\\{host}@{}\\{token}", request.port);
    let mount_point = format!("{drive}:");
    if Path::new(&format!("{drive}:\\")).exists() {
        return MountResult::fail(
            "DRIVE_IN_USE",
            format!("Drive {mount_point} sudah dipakai. Pilih huruf lain."),
        );
    }

    match run_command(
        "net.exe",
        &["use", &mount_point, &unc, "/persistent:no"],
    ) {
        Ok((true, text)) => MountResult::done(
            drive,
            unc,
            if text.is_empty() {
                format!("Drive {mount_point} terpasang.")
            } else {
                text
            },
        ),
        Ok((false, text)) => MountResult::fail("MOUNT_FAILED", friendly_failure(&text)),
        Err(error) => MountResult::fail("MOUNT_FAILED", error),
    }
}

pub fn unmount(request: UnmountRequest) -> MountResult {
    let drive = match normalize_drive(&request.drive) {
        Some(value) => value,
        None => return MountResult::fail("BAD_DRIVE", "Huruf drive tidak valid."),
    };
    let mount_point = format!("{drive}:");
    match run_command("net.exe", &["use", &mount_point, "/delete", "/y"]) {
        Ok((true, _)) => MountResult {
            ok: true,
            code: "OK".to_string(),
            message: format!("Drive {mount_point} dilepas."),
            drive: Some(drive),
            unc: None,
        },
        Ok((false, text)) => MountResult::fail("NOT_MOUNTED", friendly_failure(&text)),
        Err(error) => MountResult::fail("NOT_MOUNTED", error),
    }
}

pub fn list() -> Vec<MountRecord> {
    let mut records = Vec::new();
    let Ok((_, text)) = run_command("net.exe", &["use"]) else {
        return records;
    };
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 3 {
            continue;
        }
        if parts[0] != "OK" {
            continue;
        }
        let drive = match parts[1].strip_suffix(':') {
            Some(value) if value.len() == 1 => value.to_uppercase(),
            _ => continue,
        };
        records.push(MountRecord {
            drive,
            unc: parts[2].to_string(),
            state: "mounted".to_string(),
        });
    }
    records
}

pub fn open(target: &str) -> Result<(), String> {
    if target.trim().is_empty() {
        return Err("Path kosong.".to_string());
    }
    run_command("explorer.exe", &[target])
        .map(|_| ())
        .map_err(|error| error)
}

fn friendly_failure(text: &str) -> String {
    let lower = text.to_lowercase();
    if lower.contains("53") || lower.contains("network path") || lower.contains("jaringan") {
        return "PC sumber tidak menjawab. Periksa alamat, port, dan firewall.".to_string();
    }
    if lower.contains("1219") || lower.contains("credentials") || lower.contains("kredensial") {
        return "Windows menolak koneksi karena kredensial lain sedang dipakai untuk PC itu. Putuskan pemetaan lama lalu ulangi.".to_string();
    }
    if lower.contains("85") || lower.contains("already") || lower.contains("sudah") {
        return "Huruf drive sudah dipakai.".to_string();
    }
    if text.is_empty() {
        "Pemasangan gagal tanpa pesan dari Windows.".to_string()
    } else {
        text.to_string()
    }
}

fn normalize_drive(value: &str) -> Option<String> {
    let trimmed = value.trim().trim_end_matches(':').to_uppercase();
    let mut chars = trimmed.chars();
    let letter = chars.next()?;
    if chars.next().is_some() {
        return None;
    }
    if !letter.is_ascii_uppercase() || letter < 'D' {
        return None;
    }
    Some(letter.to_string())
}

fn valid_host(value: &str) -> bool {
    if value.is_empty() || value.len() > 253 {
        return false;
    }
    if value.starts_with('-') || value.ends_with('-') || value.contains("..") {
        return false;
    }
    value
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '.' || character == '-')
}

fn valid_token(value: &str) -> bool {
    (6..=40).contains(&value.len())
        && value
            .chars()
            .all(|character| character.is_ascii_lowercase() || character.is_ascii_digit())
}
