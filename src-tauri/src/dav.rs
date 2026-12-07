//! Server WebDAV kecil untuk satu folder.
//!
//! Windows memetakan drive lewat redirector WebDAV, jadi server harus menjawab
//! OPTIONS, PROPFIND, GET, PUT, MKCOL, DELETE, MOVE, COPY, LOCK, UNLOCK.
//! Token acak menjadi segmen path pertama, sehingga UNC `\\host@port\token`
//! hanya membuka folder ini.

use std::collections::HashMap;
use std::io::SeekFrom;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::body::{to_bytes, Body};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::Response;
use axum::Router;
use futures_util::StreamExt;
use rand::Rng;
use tokio::fs::{self, File};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

const MAX_COPY_DEPTH: usize = 64;
const FAIL_LIMIT: u32 = 10;
const FAIL_WINDOW: Duration = Duration::from_secs(60);
const LOCK_TTL: Duration = Duration::from_secs(3600);

/// Penerima log aktivitas; Tauri memberi closure yang memancarkan event.
pub type ActivitySink = Arc<dyn Fn(&str, String, &str) + Send + Sync>;

struct Attempts {
    count: u32,
    since: Instant,
}

struct LockEntry {
    token: String,
    since: Instant,
}

pub struct DavCtx {
    root: PathBuf,
    token: String,
    read_only: bool,
    requests: Arc<AtomicU64>,
    log: ActivitySink,
    pairing_code: String,
    allowed_ips: Vec<IpAddr>,
    token_fails: Mutex<HashMap<IpAddr, Attempts>>,
    pair_fails: Mutex<HashMap<IpAddr, Attempts>>,
    locks: Mutex<HashMap<PathBuf, LockEntry>>,
}

pub struct DavServer {
    pub stop: Option<oneshot::Sender<()>>,
    pub task: tokio::task::JoinHandle<()>,
}

#[allow(clippy::too_many_arguments)]
pub fn spawn(
    log: ActivitySink,
    listener: TcpListener,
    root: PathBuf,
    token: String,
    read_only: bool,
    requests: Arc<AtomicU64>,
    pairing_code: String,
    allowed_ips: Vec<IpAddr>,
) -> DavServer {
    let ctx = Arc::new(DavCtx {
        root,
        token,
        read_only,
        requests,
        log: log.clone(),
        pairing_code,
        allowed_ips,
        token_fails: Mutex::new(HashMap::new()),
        pair_fails: Mutex::new(HashMap::new()),
        locks: Mutex::new(HashMap::new()),
    });
    let router = Router::new().fallback(handle).with_state(ctx);
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let shutdown = async move {
        let _ = stop_rx.await;
    };
    let task = tokio::spawn(async move {
        if let Err(error) = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(shutdown)
        .await
        {
            log("ERROR", format!("Server berhenti: {error}"), "error");
        }
    });
    DavServer {
        stop: Some(stop_tx),
        task,
    }
}

fn attempts_exceeded(fails: &Mutex<HashMap<IpAddr, Attempts>>, ip: IpAddr) -> bool {
    let guard = fails.lock().unwrap_or_else(|poison| poison.into_inner());
    match guard.get(&ip) {
        Some(entry) if entry.since.elapsed() < FAIL_WINDOW => entry.count >= FAIL_LIMIT,
        _ => false,
    }
}

fn record_failure(fails: &Mutex<HashMap<IpAddr, Attempts>>, ip: IpAddr) {
    let mut guard = fails.lock().unwrap_or_else(|poison| poison.into_inner());
    if guard.len() > 64 {
        guard.retain(|_, entry| entry.since.elapsed() < FAIL_WINDOW);
    }
    let entry = guard.entry(ip).or_insert_with(|| Attempts {
        count: 0,
        since: Instant::now(),
    });
    if entry.since.elapsed() >= FAIL_WINDOW {
        entry.count = 0;
        entry.since = Instant::now();
    }
    entry.count = entry.count.saturating_add(1);
}

fn constant_eq(left: &str, right: &str) -> bool {
    let a = left.as_bytes();
    let b = right.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for index in 0..a.len() {
        diff |= a[index] ^ b[index];
    }
    diff == 0
}

async fn handle(
    State(ctx): State<Arc<DavCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
) -> Response {
    let ip = peer.ip();
    if !ctx.allowed_ips.is_empty() && !ctx.allowed_ips.contains(&ip) {
        return plain(StatusCode::FORBIDDEN, "Alamat ini tidak diizinkan.");
    }

    let method = request.method().clone();
    let headers = request.headers().clone();
    let raw_path = request.uri().path().to_string();

    if method == Method::OPTIONS && raw_path == "/" {
        return options_response();
    }

    if raw_path == "/pair" || raw_path == "/pair/" {
        return pairing(&ctx, ip, method, request).await;
    }

    if attempts_exceeded(&ctx.token_fails, ip) {
        return plain(
            StatusCode::TOO_MANY_REQUESTS,
            "Terlalu banyak percobaan. Tunggu satu menit.",
        );
    }

    let relative = match strip_token(&raw_path, &ctx.token) {
        Some(value) => value,
        None => {
            if method != Method::OPTIONS && raw_path != "/" {
                record_failure(&ctx.token_fails, ip);
            }
            return plain(StatusCode::NOT_FOUND, "Alamat tidak dikenali.");
        }
    };
    let target = match resolve(&ctx.root, &relative).await {
        Some(value) => value,
        None => return plain(StatusCode::FORBIDDEN, "Path ditolak."),
    };
    if relative.is_empty() && is_mutating(method.as_str()) {
        return plain(StatusCode::FORBIDDEN, "Akar share tidak bisa diubah.");
    }
    if ctx.read_only && is_mutating(method.as_str()) {
        return plain(StatusCode::FORBIDDEN, "Sesi ini hanya baca.");
    }
    if is_mutating(method.as_str()) && lock_blocks(&ctx, &target, &headers) {
        return plain(StatusCode::LOCKED, "Berkas sedang dikunci klien lain.");
    }

    ctx.requests.fetch_add(1, Ordering::Relaxed);
    let shown = if relative.is_empty() {
        "/".to_string()
    } else {
        format!("/{relative}")
    };
    (ctx.log)(method.as_str(), format!("{shown} dari {ip}"), "info");

    match method.as_str() {
        "OPTIONS" => options_response(),
        "PROPFIND" => propfind(&ctx, &headers, &target, &relative).await,
        "GET" | "HEAD" => head_or_get(&headers, &target, method.as_str() == "HEAD").await,
        "PUT" => put_file(&target, request.into_body()).await,
        "MKCOL" => mkcol(&target).await,
        "DELETE" => delete_target(&target).await,
        "MOVE" => move_or_copy(&ctx, &headers, &target, true).await,
        "COPY" => move_or_copy(&ctx, &headers, &target, false).await,
        "PROPPATCH" => proppatch(),
        "LOCK" => lock_target(&ctx, &target),
        "UNLOCK" => unlock_target(&ctx, &target, &headers),
        _ => method_not_allowed(),
    }
}

/// Endpoint pairing: satu-satunya jalur tanpa token. Kode 6 digit membatasi
/// siapa yang boleh menukar token, dan percobaan gagal dibatasi per alamat.
async fn pairing(ctx: &Arc<DavCtx>, ip: IpAddr, method: Method, request: Request) -> Response {
    if method != Method::POST {
        return plain(StatusCode::METHOD_NOT_ALLOWED, "Hanya POST yang dilayani di /pair.");
    }

    if attempts_exceeded(&ctx.pair_fails, ip) {
        return plain(
            StatusCode::TOO_MANY_REQUESTS,
            "Terlalu banyak percobaan. Tunggu satu menit.",
        );
    }

    let body = match to_bytes(request.into_body(), 1024).await {
        Ok(value) => value,
        Err(_) => return plain(StatusCode::BAD_REQUEST, "Permintaan terlalu besar."),
    };
    let parsed: serde_json::Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return plain(StatusCode::BAD_REQUEST, "Body bukan JSON."),
    };
    let code = parsed
        .get("code")
        .and_then(|value| value.as_str())
        .unwrap_or("");

    if constant_eq(code, &ctx.pairing_code) {
        (ctx.log)("PAIR", format!("Kode pairing benar dari {ip}."), "ok");
        return json_response(
            StatusCode::OK,
            serde_json::json!({ "token": ctx.token }).to_string(),
        );
    }

    record_failure(&ctx.pair_fails, ip);
    (ctx.log)(
        "ERROR",
        format!("Kode pairing salah dari {ip}."),
        "warn",
    );

    if attempts_exceeded(&ctx.pair_fails, ip) {
        (ctx.log)(
            "ERROR",
            format!("Pairing ditahan untuk {ip} karena terlalu banyak percobaan."),
            "warn",
        );
        return plain(
            StatusCode::TOO_MANY_REQUESTS,
            "Terlalu banyak percobaan. Tunggu satu menit.",
        );
    }

    plain(StatusCode::FORBIDDEN, "Kode pairing salah.")
}

fn is_mutating(method: &str) -> bool {
    matches!(
        method,
        "PUT" | "MKCOL" | "DELETE" | "MOVE" | "COPY" | "PROPPATCH"
    )
}

fn strip_token(path: &str, token: &str) -> Option<String> {
    let decoded: Vec<String> = path
        .split('/')
        .filter(|segment| !segment.is_empty())
        .map(decode_segment)
        .collect();
    let mut start = 0;
    if let Some(first) = decoded.first() {
        if first.eq_ignore_ascii_case("DavWWWRoot") {
            start = 1;
        }
    }
    let candidate = decoded.get(start)?;
    if !constant_eq(&candidate.to_ascii_lowercase(), &token.to_ascii_lowercase()) {
        return None;
    }
    let rest: Vec<&str> = decoded
        .iter()
        .skip(start + 1)
        .map(String::as_str)
        .collect();
    Some(rest.join("/"))
}

fn decode_segment(segment: &str) -> String {
    percent_encoding::percent_decode_str(segment)
        .decode_utf8_lossy()
        .to_string()
}

fn resolve_blocking(root: &Path, relative: &str) -> Option<PathBuf> {
    let mut path = root.to_path_buf();
    for segment in relative.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".."
            || segment.contains('\\')
            || segment.contains(':')
            || segment.contains('\u{0}')
        {
            return None;
        }
        path.push(segment);
    }

    if path == root {
        return Some(path);
    }

    let canonical = match std::fs::canonicalize(&path) {
        Ok(value) => value,
        Err(_) => {
            let parent = std::fs::canonicalize(path.parent()?).ok()?;
            parent.join(path.file_name()?)
        }
    };

    if canonical.starts_with(root) {
        Some(canonical)
    } else {
        None
    }
}

/// `std::fs::canonicalize` memblokir thread, jadi dijalankan di worker blocking.
async fn resolve(root: &Path, relative: &str) -> Option<PathBuf> {
    let root = root.to_path_buf();
    let relative = relative.to_string();
    tokio::task::spawn_blocking(move || resolve_blocking(&root, &relative))
        .await
        .ok()
        .flatten()
}

async fn propfind(ctx: &DavCtx, headers: &HeaderMap, target: &Path, relative: &str) -> Response {
    if headers
        .get("depth")
        .and_then(|value| value.to_str().ok())
        .map(|value| value.eq_ignore_ascii_case("infinity"))
        .unwrap_or(false)
    {
        return plain(
            StatusCode::FORBIDDEN,
            "Depth infinity tidak didukung. Pakai 0 atau 1.",
        );
    }
    let metadata = match fs::metadata(target).await {
        Ok(value) => value,
        Err(_) => return plain(StatusCode::NOT_FOUND, "Tidak ditemukan."),
    };
    let depth = headers
        .get("depth")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("1");
    let is_dir = metadata.is_dir();
    let modified = metadata.modified().unwrap_or(UNIX_EPOCH);

    let mut entries: Vec<(PathBuf, bool, u64, SystemTime)> = vec![(
        target.to_path_buf(),
        is_dir,
        metadata.len(),
        modified,
    )];

    if is_dir && depth != "0" {
        if let Ok(mut reader) = fs::read_dir(target).await {
            while let Ok(Some(entry)) = reader.next_entry().await {
                let path = entry.path();
                if let Ok(meta) = entry.metadata().await {
                    let stamp = meta.modified().unwrap_or(UNIX_EPOCH);
                    entries.push((path, meta.is_dir(), meta.len(), stamp));
                }
            }
        }
    }

    let base = relative.trim_matches('/').to_string();
    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"utf-8\"?>");
    xml.push_str("<D:multistatus xmlns:D=\"DAV:\">");
    for (path, dir, size, stamp) in entries {
        let name = path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| ctx.token.clone());
        let rel_path = if path == target {
            base.clone()
        } else if base.is_empty() {
            name.clone()
        } else {
            format!("{base}/{name}")
        };
        let href = build_href(&ctx.token, &rel_path, dir);
        xml.push_str(&render_response(&href, &name, dir, size, stamp));
    }
    xml.push_str("</D:multistatus>");
    xml_response(StatusCode::MULTI_STATUS, xml)
}

fn build_href(token: &str, relative: &str, is_dir: bool) -> String {
    let mut href = format!("/{token}");
    if !relative.is_empty() {
        for segment in relative.split('/') {
            href.push('/');
            href.push_str(&encode_segment(segment));
        }
    }
    if is_dir {
        href.push('/');
    }
    href
}

const PATH_ESCAPE_SET: percent_encoding::AsciiSet = percent_encoding::CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'[')
    .add(b'\\')
    .add(b']')
    .add(b'^')
    .add(b'`')
    .add(b'{')
    .add(b'|')
    .add(b'}');

const PATH_ESCAPE: &percent_encoding::AsciiSet = &PATH_ESCAPE_SET;

fn encode_segment(segment: &str) -> String {
    percent_encoding::utf8_percent_encode(segment, PATH_ESCAPE).to_string()
}

fn render_response(href: &str, name: &str, is_dir: bool, size: u64, modified: SystemTime) -> String {
    let mut prop = String::new();
    prop.push_str(&format!(
        "<D:displayname>{}</D:displayname>",
        xml_escape(name)
    ));
    prop.push_str(&format!(
        "<D:getlastmodified>{}</D:getlastmodified>",
        httpdate::fmt_http_date(modified)
    ));
    if is_dir {
        prop.push_str("<D:resourcetype><D:collection/></D:resourcetype>");
    } else {
        prop.push_str("<D:resourcetype/>");
        prop.push_str(&format!(
            "<D:getcontentlength>{size}</D:getcontentlength>"
        ));
        prop.push_str(&format!(
            "<D:getcontenttype>{}</D:getcontenttype>",
            content_type(name)
        ));
    }
    format!(
        "<D:response><D:href>{}</D:href><D:propstat><D:prop>{prop}</D:prop>\
         <D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>",
        xml_escape(href)
    )
}

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn content_type(name: &str) -> &'static str {
    let extension = Path::new(name)
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "txt" | "log" | "ini" => "text/plain",
        "md" => "text/markdown",
        "json" => "application/json",
        "xml" => "application/xml",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "ts" => "text/plain",
        "csv" => "text/csv",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "7z" => "application/x-7z-compressed",
        "rar" => "application/vnd.rar",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "mkv" => "video/x-matroska",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

async fn head_or_get(headers: &HeaderMap, target: &Path, head_only: bool) -> Response {
    let metadata = match fs::metadata(target).await {
        Ok(value) => value,
        Err(_) => return plain(StatusCode::NOT_FOUND, "Tidak ditemukan."),
    };
    if metadata.is_dir() {
        return plain(StatusCode::METHOD_NOT_ALLOWED, "Folder tidak bisa diunduh langsung.");
    }
    let total = metadata.len();
    let modified = metadata.modified().unwrap_or(UNIX_EPOCH);
    let name = target
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let wanted = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| parse_range(value, total));

    let mut builder = Response::builder()
        .status(if wanted.is_some() {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, content_type(&name))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::LAST_MODIFIED, httpdate::fmt_http_date(modified));

    let (offset, length) = match wanted {
        Some((start, end)) => {
            builder = builder.header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total}"),
            );
            (start, end.saturating_sub(start) + 1)
        }
        None => (0, total),
    };
    builder = builder.header(header::CONTENT_LENGTH, length.to_string());

    if head_only || length == 0 {
        return builder
            .body(Body::empty())
            .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."));
    }

    let mut file = match File::open(target).await {
        Ok(value) => value,
        Err(_) => return plain(StatusCode::NOT_FOUND, "Tidak ditemukan."),
    };
    if offset > 0 && file.seek(SeekFrom::Start(offset)).await.is_err() {
        return plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal membaca file.");
    }
    let reader = file.take(length);
    builder
        .body(Body::from_stream(tokio_util::io::ReaderStream::new(reader)))
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."))
}

fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (start_text, end_text) = spec.split_once('-')?;
    if total == 0 {
        return None;
    }
    let last = total - 1;
    if start_text.is_empty() {
        let suffix: u64 = end_text.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        return Some((start, last));
    }
    let start: u64 = start_text.trim().parse().ok()?;
    if start > last {
        return None;
    }
    let end = if end_text.trim().is_empty() {
        last
    } else {
        end_text.trim().parse::<u64>().ok()?.min(last)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

async fn put_file(target: &Path, body: Body) -> Response {
    if let Ok(meta) = fs::metadata(target).await {
        if meta.is_dir() {
            return plain(StatusCode::CONFLICT, "Path ini folder.");
        }
    }
    let parent = match target.parent() {
        Some(value) => value.to_path_buf(),
        None => return plain(StatusCode::CONFLICT, "Folder induk tidak ada."),
    };
    match fs::metadata(&parent).await {
        Ok(meta) if meta.is_dir() => {}
        _ => return plain(StatusCode::CONFLICT, "Folder induk tidak ada."),
    }

    let existed = fs::metadata(target).await.is_ok();
    let temp = parent.join(format!(".rdrive-{}.tmp", random_hex(8)));
    let mut file = match File::create(&temp).await {
        Ok(value) => value,
        Err(error) => {
            return plain(
                StatusCode::CONFLICT,
                format!("Tidak bisa menulis di folder ini: {error}"),
            )
        }
    };

    let mut stream = body.into_data_stream();
    while let Some(chunk) = stream.next().await {
        match chunk {
            Ok(bytes) => {
                if let Err(error) = file.write_all(&bytes).await {
                    let _ = fs::remove_file(&temp).await;
                    return plain(
                        StatusCode::INSUFFICIENT_STORAGE,
                        format!("Gagal menulis file: {error}"),
                    );
                }
            }
            Err(_) => {
                let _ = fs::remove_file(&temp).await;
                return plain(StatusCode::BAD_REQUEST, "Isi permintaan terputus.");
            }
        }
    }
    if let Err(error) = file.flush().await {
        let _ = fs::remove_file(&temp).await;
        return plain(
            StatusCode::INSUFFICIENT_STORAGE,
            format!("Gagal menutup file: {error}"),
        );
    }
    drop(file);

    // rename mengganti berkas tujuan pada volume yang sama, jadi tujuan tidak
    // dihapus lebih dulu dan pembaca tidak pernah melihat berkas hilang.
    if let Err(error) = fs::rename(&temp, target).await {
        let _ = fs::remove_file(&temp).await;
        return plain(
            StatusCode::INSUFFICIENT_STORAGE,
            format!("Gagal menaruh file: {error}"),
        );
    }

    empty(if existed {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::CREATED
    })
}

async fn mkcol(target: &Path) -> Response {
    if fs::metadata(target).await.is_ok() {
        return plain(StatusCode::METHOD_NOT_ALLOWED, "Sudah ada.");
    }
    match fs::create_dir(target).await {
        Ok(()) => empty(StatusCode::CREATED),
        Err(error) => plain(
            StatusCode::CONFLICT,
            format!("Tidak bisa membuat folder: {error}"),
        ),
    }
}

async fn delete_target(target: &Path) -> Response {
    match fs::symlink_metadata(target).await {
        Ok(meta) => {
            let result = if meta.is_dir() {
                fs::remove_dir_all(target).await
            } else {
                fs::remove_file(target).await
            };
            match result {
                Ok(()) => empty(StatusCode::NO_CONTENT),
                Err(error) => plain(
                    StatusCode::CONFLICT,
                    format!("Gagal menghapus: {error}"),
                ),
            }
        }
        Err(_) => plain(StatusCode::NOT_FOUND, "Tidak ditemukan."),
    }
}

async fn move_or_copy(ctx: &DavCtx, headers: &HeaderMap, source: &Path, is_move: bool) -> Response {
    let destination = match headers
        .get("destination")
        .and_then(|value| value.to_str().ok())
    {
        Some(value) => value,
        None => return plain(StatusCode::BAD_REQUEST, "Header Destination tidak ada."),
    };
    let destination_path = match destination_path(destination) {
        Some(value) => value,
        None => return plain(StatusCode::BAD_REQUEST, "Alamat tujuan tidak dikenali."),
    };
    let destination_relative = match strip_token(&destination_path, &ctx.token) {
        Some(value) => value,
        None => return plain(StatusCode::BAD_REQUEST, "Alamat tujuan tidak dikenali."),
    };
    if destination_relative.is_empty() {
        return plain(StatusCode::FORBIDDEN, "Akar share tidak bisa dijadikan tujuan.");
    }
    let target = match resolve(&ctx.root, &destination_relative).await {
        Some(value) => value,
        None => return plain(StatusCode::FORBIDDEN, "Tujuan ditolak."),
    };
    if target == source {
        return empty(StatusCode::NO_CONTENT);
    }
    if lock_blocks(ctx, source, headers) || lock_blocks(ctx, &target, headers) {
        return plain(StatusCode::LOCKED, "Berkas sedang dikunci klien lain.");
    }
    let overwrite = headers
        .get("overwrite")
        .and_then(|value| value.to_str().ok())
        .map(|value| !value.eq_ignore_ascii_case("F"))
        .unwrap_or(true);
    let existed = fs::metadata(&target).await.is_ok();
    if existed && !overwrite {
        return plain(StatusCode::PRECONDITION_FAILED, "Tujuan sudah ada.");
    }
    match fs::metadata(source).await {
        Ok(_) => {}
        Err(_) => return plain(StatusCode::NOT_FOUND, "Sumber tidak ada."),
    }
    if let Some(parent) = target.parent() {
        match fs::metadata(parent).await {
            Ok(meta) if meta.is_dir() => {}
            _ => return plain(StatusCode::CONFLICT, "Folder tujuan tidak ada."),
        }
    }

    if existed && fs::metadata(&target).await.map(|meta| meta.is_dir()).unwrap_or(false) {
        if let Err(error) = remove_path(&target).await {
            return plain(
                StatusCode::CONFLICT,
                format!("Tidak bisa menimpa tujuan: {error}"),
            );
        }
    }

    let result = if is_move {
        match fs::rename(source, &target).await {
            Ok(()) => Ok(()),
            Err(_) => match copy_path(source, &target, 0).await {
                Ok(()) => remove_path(source).await,
                Err(error) => Err(error),
            },
        }
    } else {
        copy_path(source, &target, 0).await
    };

    match result {
        Ok(()) => empty(if existed {
            StatusCode::NO_CONTENT
        } else {
            StatusCode::CREATED
        }),
        Err(error) => plain(
            StatusCode::INSUFFICIENT_STORAGE,
            format!("Gagal memindahkan: {error}"),
        ),
    }
}

fn destination_path(value: &str) -> Option<String> {
    let trimmed = value.trim();
    let without_scheme = match trimmed.find("://") {
        Some(index) => {
            let after = &trimmed[index + 3..];
            match after.find('/') {
                Some(slash) => &after[slash..],
                None => "/",
            }
        }
        None => trimmed,
    };
    let path = without_scheme.split('?').next().unwrap_or(without_scheme);
    if !path.starts_with('/') {
        return None;
    }
    Some(path.to_string())
}

async fn copy_path(from: &Path, to: &Path, depth: usize) -> std::io::Result<()> {
    if depth > MAX_COPY_DEPTH {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "folder terlalu dalam",
        ));
    }
    let meta = fs::metadata(from).await?;
    if meta.is_dir() {
        fs::create_dir_all(to).await?;
        let mut reader = fs::read_dir(from).await?;
        while let Some(entry) = reader.next_entry().await? {
            let child_from = entry.path();
            let child_to = to.join(entry.file_name());
            Box::pin(copy_path(&child_from, &child_to, depth + 1)).await?;
        }
    } else {
        fs::copy(from, to).await?;
    }
    Ok(())
}

async fn remove_path(path: &Path) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(path).await?;
    if meta.is_dir() {
        fs::remove_dir_all(path).await
    } else {
        fs::remove_file(path).await
    }
}

fn options_response() -> Response {
    Response::builder()
        .status(StatusCode::OK)
        .header("dav", "1, 2")
        .header("ms-author-via", "DAV")
        .header(header::ALLOW, ALLOW_LIST)
        .header(header::ACCEPT_RANGES, "bytes")
        .body(Body::empty())
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."))
}

const ALLOW_LIST: &str = "OPTIONS, GET, HEAD, POST, DELETE, PROPFIND, PROPPATCH, PUT, MKCOL, COPY, MOVE, LOCK, UNLOCK";

fn proppatch() -> Response {
    let body = "<?xml version=\"1.0\" encoding=\"utf-8\"?><D:multistatus xmlns:D=\"DAV:\"><D:response><D:href>/</D:href><D:propstat><D:prop/><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>".to_string();
    xml_response(StatusCode::MULTI_STATUS, body)
}

fn active_lock(ctx: &DavCtx, target: &Path) -> Option<String> {
    let mut guard = ctx.locks.lock().unwrap_or_else(|poison| poison.into_inner());
    let expired = guard
        .get(target)
        .map(|entry| entry.since.elapsed() >= LOCK_TTL)
        .unwrap_or(false);
    if expired {
        guard.remove(target);
    }
    guard.get(target).map(|entry| entry.token.clone())
}

/// Penulisan ke berkas yang dikunci harus menyertakan lock token di header If.
fn lock_blocks(ctx: &DavCtx, target: &Path, headers: &HeaderMap) -> bool {
    let Some(token) = active_lock(ctx, target) else {
        return false;
    };
    let presented = headers
        .get("if")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    !presented.contains(token.as_str())
}

fn normalize_lock_token(value: &str) -> String {
    value
        .trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .to_string()
}

fn lock_target(ctx: &DavCtx, target: &Path) -> Response {
    let mut guard = ctx.locks.lock().unwrap_or_else(|poison| poison.into_inner());
    if let Some(entry) = guard.get(target) {
        if entry.since.elapsed() < LOCK_TTL {
            return plain(StatusCode::LOCKED, "Berkas sudah dikunci klien lain.");
        }
        guard.remove(target);
    }
    let token = format!("opaquelocktoken:{}", random_hex(16));
    guard.insert(
        target.to_path_buf(),
        LockEntry {
            token: token.clone(),
            since: Instant::now(),
        },
    );
    drop(guard);
    let body = format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?><D:prop xmlns:D=\"DAV:\"><D:lockdiscovery><D:activelock>\
<D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope>\
<D:depth>0</D:depth><D:timeout>Second-3600</D:timeout>\
<D:locktoken><D:href>{token}</D:href></D:locktoken></D:activelock></D:lockdiscovery></D:prop>"
    );
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/xml; charset=utf-8")
        .header("lock-token", format!("<{token}>"))
        .header("timeout", "Second-3600")
        .body(Body::from(body))
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."))
}

fn unlock_target(ctx: &DavCtx, target: &Path, headers: &HeaderMap) -> Response {
    let presented = match headers
        .get("lock-token")
        .and_then(|value| value.to_str().ok())
    {
        Some(value) => normalize_lock_token(value),
        None => return plain(StatusCode::BAD_REQUEST, "Header Lock-Token tidak ada."),
    };
    let mut guard = ctx.locks.lock().unwrap_or_else(|poison| poison.into_inner());
    let Some(entry) = guard.get(target) else {
        return plain(StatusCode::CONFLICT, "Berkas tidak sedang dikunci.");
    };
    if !constant_eq(&presented, &entry.token) {
        return plain(StatusCode::CONFLICT, "Lock token tidak cocok.");
    }
    guard.remove(target);
    empty(StatusCode::NO_CONTENT)
}

fn method_not_allowed() -> Response {
    Response::builder()
        .status(StatusCode::METHOD_NOT_ALLOWED)
        .header(header::ALLOW, ALLOW_LIST)
        .body(Body::from("Metode tidak didukung."))
        .unwrap_or_else(|_| plain(StatusCode::METHOD_NOT_ALLOWED, "Metode tidak didukung."))
}

fn plain(status: StatusCode, message: impl Into<String>) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(Body::from(message.into()))
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

fn empty(status: StatusCode) -> Response {
    Response::builder()
        .status(status)
        .body(Body::empty())
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

fn xml_response(status: StatusCode, body: String) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/xml; charset=utf-8")
        .body(Body::from(body))
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."))
}

fn json_response(status: StatusCode, body: String) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(body))
        .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyusun respons."))
}

pub fn random_hex(bytes: usize) -> String {
    let mut rng = rand::thread_rng();
    let mut out = String::with_capacity(bytes * 2);
    for _ in 0..bytes {
        out.push_str(&format!("{:02x}", rng.gen::<u8>()));
    }
    out
}
