//! Pemasangan folder share sebagai drive Windows lewat redirector WebDAV.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::proc::run_command;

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

/// Tipe startup layanan: automatic, manual, disabled, atau unknown.
pub fn webclient_start_type() -> String {
    let Ok((_, text)) = run_command("sc.exe", &["qc", "WebClient"]) else {
        return "unknown".to_string();
    };
    for line in text.lines() {
        if !line.to_uppercase().contains("START_TYPE") {
            continue;
        }
        let upper = line.to_uppercase();
        if upper.contains("AUTO_START") {
            return "automatic".to_string();
        }
        if upper.contains("DEMAND_START") {
            return "manual".to_string();
        }
        if upper.contains("DISABLED") {
            return "disabled".to_string();
        }
        if upper.contains("BOOT_START") || upper.contains("SYSTEM_START") {
            return "automatic".to_string();
        }
    }
    "unknown".to_string()
}

/// Menjalankan skrip .cmd sementara dengan satu izin UAC. Nama berkas acak dan
/// dibuat dengan create_new supaya jalur itu tidak bisa disiapkan pihak lain
/// sebelum skrip dijalankan dengan hak administrator.
fn run_elevated_script(body: &str) -> Result<(bool, String), String> {
    use std::io::Write;
    let path = std::env::temp_dir().join(format!("rdrive-{}.cmd", crate::dav::random_hex(8)));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|error| format!("Tidak bisa menulis skrip sementara: {error}"))?;
    if let Err(error) = file.write_all(body.as_bytes()) {
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err(format!("Tidak bisa menulis skrip sementara: {error}"));
    }
    drop(file);
    let display = path.to_string_lossy().replace('\'', "''");
    let elevate =
        format!("Start-Process -Verb RunAs -Wait -WindowStyle Hidden -FilePath '{display}'");
    let result = run_command(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &elevate,
        ],
    );
    let _ = std::fs::remove_file(&path);
    result
}

/// Menyalakan WebClient sekaligus menjadikannya otomatis lewat satu UAC.
pub fn enable_webclient() -> MountResult {
    let running = webclient_running();
    let start_type = webclient_start_type();

    if start_type == "disabled" {
        return MountResult::fail(
            "WEBCLIENT_DISABLED",
            "Layanan WebClient berstatus Disabled, biasanya karena kebijakan kantor. Minta admin mengaktifkannya, aplikasi tidak bisa memaksa.",
        );
    }
    if running && start_type == "automatic" {
        return MountResult {
            ok: true,
            code: "ALREADY_READY".to_string(),
            message: "Layanan WebClient sudah berjalan dan otomatis saat Windows menyala.".to_string(),
            drive: None,
            unc: None,
        };
    }

    let outcome = run_elevated_script(
        "@echo off\r\nsc.exe config WebClient start= auto\r\nnet.exe start WebClient\r\n",
    );
    std::thread::sleep(Duration::from_millis(900));

    let running_after = webclient_running();
    let start_after = webclient_start_type();
    if running_after && start_after == "automatic" {
        return MountResult {
            ok: true,
            code: "OK".to_string(),
            message: "Layanan WebClient berjalan dan otomatis. Ulangi pemasangan drive.".to_string(),
            drive: None,
            unc: None,
        };
    }
    if running_after {
        return MountResult::fail(
            "WEBCLIENT_MANUAL",
            "Layanan berjalan, tetapi startup belum menjadi otomatis. Coba tombol sekali lagi.",
        );
    }
    let detail = outcome
        .map(|(_, text)| text)
        .unwrap_or_else(|error| error);
    MountResult::fail(
        "WEBCLIENT_FAILED",
        format!("Layanan belum berjalan. Izin admin mungkin ditolak. {detail}"),
    )
}

/// Mengendalikan layanan yang sudah berjalan: stop atau restart, satu UAC.
pub fn control_webclient(action: &str) -> MountResult {
    let action = action.trim().to_lowercase();
    if action == "start" {
        return enable_webclient();
    }
    if action != "stop" && action != "restart" {
        return MountResult::fail("BAD_ACTION", "Aksi layanan harus start, stop, atau restart.");
    }
    let running = webclient_running();
    if action == "stop" && !running {
        return MountResult {
            ok: true,
            code: "ALREADY_STOPPED".to_string(),
            message: "Layanan WebClient memang sudah berhenti.".to_string(),
            drive: None,
            unc: None,
        };
    }
    if webclient_start_type() == "disabled" {
        return MountResult::fail(
            "WEBCLIENT_DISABLED",
            "Layanan WebClient Disabled oleh kebijakan, aksi ini tidak bisa dijalankan.",
        );
    }

    let body = if action == "stop" {
        "@echo off\r\nnet.exe stop WebClient\r\n"
    } else {
        "@echo off\r\nnet.exe stop WebClient\r\nnet.exe start WebClient\r\n"
    };
    let outcome = run_elevated_script(body);
    std::thread::sleep(Duration::from_millis(1200));
    let running_after = webclient_running();

    match outcome {
        Ok((true, _)) => {
            if action == "stop" {
                if running_after {
                    MountResult::fail(
                        "WEBCLIENT_STOP_FAILED",
                        "Layanan masih berjalan. Kemungkinan ada proses yang memakainya, coba lagi.",
                    )
                } else {
                    MountResult {
                        ok: true,
                        code: "OK".to_string(),
                        message:
                            "Layanan WebClient dihentikan. Drive yang terpasang di PC ini sudah terputus."
                                .to_string(),
                        drive: None,
                        unc: None,
                    }
                }
            } else if running_after {
                MountResult {
                    ok: true,
                    code: "OK".to_string(),
                    message: "Layanan WebClient berjalan kembali.".to_string(),
                    drive: None,
                    unc: None,
                }
            } else {
                MountResult::fail("WEBCLIENT_FAILED", "Layanan belum berjalan setelah dimulai ulang.")
            }
        }
        Ok((false, text)) => MountResult::fail(
            "WEBCLIENT_FAILED",
            if text.is_empty() {
                "Izin admin ditolak atau layanan menolak perintah.".to_string()
            } else {
                text
            },
        ),
        Err(error) => MountResult::fail("WEBCLIENT_FAILED", error),
    }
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
    let mut records: Vec<MountRecord> = Vec::new();
    let Ok((_, text)) = run_command("net.exe", &["use"]) else {
        return records;
    };
    // Dua bentuk baris yang mungkin:
    //   OK           G:        \\host@port\token
    //                G:        \\host@port\token          <- koneksi WebDAV tanpa status
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        let mut drive: Option<String> = None;
        let mut unc: Option<String> = None;
        for part in parts {
            let is_drive = part.len() == 2
                && part.ends_with(':')
                && part.chars().next().map(|c| c.is_ascii_uppercase()).unwrap_or(false);
            if drive.is_none() && is_drive {
                drive = Some(part[..1].to_uppercase());
                continue;
            }
            if drive.is_some() && unc.is_none() && part.starts_with("\\\\") {
                unc = Some(part.to_string());
            }
        }
        if let (Some(drive), Some(unc)) = (drive, unc) {
            if records.iter().any(|record| record.drive == drive) {
                continue;
            }
            records.push(MountRecord {
                drive,
                unc,
                state: "mounted".to_string(),
            });
        }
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
