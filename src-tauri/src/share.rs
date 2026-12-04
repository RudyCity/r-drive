//! Satu sesi bagikan: bind port, jalankan server WebDAV, kirim beacon LAN.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use rand::Rng;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::net::TcpListener;
use tokio::sync::Mutex;

use crate::util::{activity, hostname, local_ips, now_ms};
use crate::{dav, discovery};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareConfig {
    pub folder: String,
    pub port: u16,
    pub read_only: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareSession {
    pub folder: String,
    pub folder_name: String,
    pub port: u16,
    pub token: String,
    pub unc: String,
    pub read_only: bool,
    pub requests: u64,
    pub started_at_ms: u64,
    pub urls: Vec<String>,
}

pub struct Running {
    folder: String,
    folder_name: String,
    port: u16,
    token: String,
    unc: String,
    read_only: bool,
    started_at_ms: u64,
    requests: Arc<AtomicU64>,
    urls: Vec<String>,
    server: dav::DavServer,
    beacon: tauri::async_runtime::JoinHandle<()>,
}

impl Running {
    fn session(&self) -> ShareSession {
        ShareSession {
            folder: self.folder.clone(),
            folder_name: self.folder_name.clone(),
            port: self.port,
            token: self.token.clone(),
            unc: self.unc.clone(),
            read_only: self.read_only,
            requests: self.requests.load(Ordering::Relaxed),
            started_at_ms: self.started_at_ms,
            urls: self.urls.clone(),
        }
    }
}

#[derive(Default)]
pub struct ShareState {
    pub inner: Mutex<Option<Running>>,
}

impl ShareState {
    pub fn new() -> Self {
        Self::default()
    }
}

pub async fn start(
    app: &tauri::AppHandle,
    state: &ShareState,
    config: ShareConfig,
) -> Result<ShareSession, String> {
    let folder = Path::new(config.folder.trim());
    if !folder.is_dir() {
        return Err(format!(
            "Folder {} tidak bisa dibuka. Periksa path dan izin akses.",
            config.folder
        ));
    }
    if config.port < 1024 {
        return Err("Port minimal 1024.".to_string());
    }

    let mut guard = state.inner.lock().await;
    if guard.is_some() {
        return Err("Sesi bagikan sudah berjalan. Hentikan dulu.".to_string());
    }

    let listener = TcpListener::bind(("0.0.0.0", config.port))
        .await
        .map_err(|error| format!("Port {} tidak bisa dipakai: {error}", config.port))?;

    let token = random_token(10);
    let addresses = local_ips();
    let first_address = addresses
        .first()
        .cloned()
        .unwrap_or_else(|| "127.0.0.1".to_string());
    let unc = format!("\\\\{}@{}\\{}", first_address, config.port, token);
    let urls: Vec<String> = addresses
        .iter()
        .map(|address| format!("http://{address}:{}/{token}", config.port))
        .collect();
    let folder_name = folder
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "folder".to_string());
    let requests = Arc::new(AtomicU64::new(0));
    let started_at_ms = now_ms();

    let sink: dav::ActivitySink = {
        let handle = app.clone();
        Arc::new(move |kind: &str, message: String, level: &str| {
            crate::util::activity(&handle, kind, message, level, None);
        })
    };
    let server = dav::spawn(
        sink,
        listener,
        folder.to_path_buf(),
        token.clone(),
        config.read_only,
        requests.clone(),
    );
    let beacon = discovery::spawn_beacon(
        hostname(),
        config.port,
        token.clone(),
        folder_name.clone(),
        config.read_only,
    );

    let session = ShareSession {
        folder: folder.to_string_lossy().to_string(),
        folder_name: folder_name.clone(),
        port: config.port,
        token,
        unc: unc.clone(),
        read_only: config.read_only,
        requests: 0,
        started_at_ms,
        urls,
    };

    let _ = app.emit_share(session.clone());
    activity(
        app,
        "SHARE",
        format!(
            "Folder {} dibagikan di port {}. {}",
            folder_name,
            config.port,
            if config.read_only {
                "Mode hanya baca."
            } else {
                "Mode baca tulis."
            }
        ),
        "ok",
        Some(unc.clone()),
    );

    *guard = Some(Running {
        folder: session.folder.clone(),
        folder_name,
        port: config.port,
        token: session.token.clone(),
        unc,
        read_only: config.read_only,
        started_at_ms,
        requests,
        urls: session.urls.clone(),
        server,
        beacon,
    });

    Ok(session)
}

pub async fn stop(app: &tauri::AppHandle, state: &ShareState) -> Result<(), String> {
    let mut guard = state.inner.lock().await;
    let Some(mut running) = guard.take() else {
        return Ok(());
    };
    if let Some(stop) = running.server.stop.take() {
        let _ = stop.send(());
    }
    running.beacon.abort();
    running.server.task.abort();
    activity(app, "SHARE", "Sesi bagikan dihentikan.", "info", None);
    let _: Result<(), _> = app.emit("rdrive://share", Option::<ShareSession>::None);
    Ok(())
}

pub async fn status(state: &ShareState) -> Option<ShareSession> {
    let guard = state.inner.lock().await;
    guard.as_ref().map(|running| running.session())
}

trait EmitShare {
    fn emit_share(&self, session: ShareSession) -> Result<(), tauri::Error>;
}

impl EmitShare for tauri::AppHandle {
    fn emit_share(&self, session: ShareSession) -> Result<(), tauri::Error> {
        use tauri::Emitter;
        self.emit("rdrive://share", Some(session))
    }
}

fn random_token(length: usize) -> String {
    const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let mut rng = rand::thread_rng();
    let mut out = String::with_capacity(length);
    for _ in 0..length {
        let index = rng.gen_range(0..ALPHABET.len());
        out.push(ALPHABET[index] as char);
    }
    out
}
