//! Klien pairing: kirim kode 6 digit ke PC sumber lewat HTTP, terima token sesi.
//! Ditulis manual supaya tidak menambah dependensi HTTP client hanya untuk satu
//! permintaan kecil.

use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const TIMEOUT: Duration = Duration::from_secs(5);
const MAX_RESPONSE: usize = 8 * 1024;

pub async fn request_token(host: &str, port: u16, code: &str) -> Result<String, String> {
    let address = format!("{host}:{port}");
    let mut stream = tokio::time::timeout(TIMEOUT, TcpStream::connect(&address))
        .await
        .map_err(|_| "PC sumber tidak menjawab. Periksa alamat, port, dan firewall.".to_string())?
        .map_err(|error| format!("Tidak bisa menyambung ke {address}: {error}"))?;

    let body = serde_json::json!({ "code": code }).to_string();
    let request = format!(
        "POST /pair HTTP/1.1\r\nHost: {address}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );

    tokio::time::timeout(TIMEOUT, stream.write_all(request.as_bytes()))
        .await
        .map_err(|_| "Permintaan pairing timeout.".to_string())?
        .map_err(|error| format!("Gagal mengirim permintaan pairing: {error}"))?;

    let mut buffer = Vec::new();
    tokio::time::timeout(TIMEOUT, async {
        let mut chunk = [0u8; 1024];
        loop {
            let size = stream.read(&mut chunk).await?;
            if size == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..size]);
            if buffer.len() > MAX_RESPONSE {
                break;
            }
        }
        Ok::<(), std::io::Error>(())
    })
    .await
    .map_err(|_| "Balasan pairing timeout.".to_string())?
    .map_err(|error| format!("Gagal membaca balasan pairing: {error}"))?;

    let text = String::from_utf8_lossy(&buffer);
    let (head, payload) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| "Balasan pairing tidak dikenali.".to_string())?;
    let status = head.lines().next().unwrap_or("");

    if !status.contains(" 200") {
        return Err(if status.contains("403") {
            "Kode pairing salah. Periksa kode di PC sumber.".to_string()
        } else if status.contains("429") {
            "Terlalu banyak percobaan. Tunggu satu menit.".to_string()
        } else {
            format!("Pairing ditolak: {status}")
        });
    }

    let parsed: serde_json::Value =
        serde_json::from_str(payload.trim()).map_err(|_| "Balasan pairing bukan JSON.".to_string())?;
    parsed
        .get("token")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string())
        .ok_or_else(|| "Balasan pairing tanpa token.".to_string())
}
