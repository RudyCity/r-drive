//! Menjalankan server WebDAV dari src/dav.rs tanpa Tauri, untuk uji protokol.

#[path = "../../src/dav.rs"]
mod dav;

use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::Arc;

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let root = PathBuf::from(args.get(1).cloned().unwrap_or_else(|| ".".to_string()));
    let port: u16 = args
        .get(2)
        .and_then(|value| value.parse().ok())
        .unwrap_or(8099);
    let token = args
        .get(3)
        .cloned()
        .unwrap_or_else(|| "tokentest".to_string());
    let read_only = args
        .get(4)
        .map(|value| value == "readonly")
        .unwrap_or(false);

    let root = tokio::fs::canonicalize(&root)
        .await
        .unwrap_or(root);
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(value) => value,
        Err(error) => {
            eprintln!("bind gagal: {error}");
            std::process::exit(2);
        }
    };

    let sink: dav::ActivitySink = Arc::new(|kind: &str, message: String, level: &str| {
        println!("[{level}] {kind} {message}");
        let _ = std::io::stdout().flush();
    });
    let requests = Arc::new(AtomicU64::new(0));
    let mut server = dav::spawn(
        sink,
        listener,
        root,
        token.clone(),
        read_only,
        requests.clone(),
        "000000".to_string(),
        Vec::new(),
    );

    println!("READY http://127.0.0.1:{port}/{token}");
    let _ = std::io::stdout().flush();

    let _ = tokio::signal::ctrl_c().await;
    if let Some(stop) = server.stop.take() {
        let _ = stop.send(());
    }
    let _ = server.task.await;
    println!("STOPPED requests={}", requests.load(std::sync::atomic::Ordering::Relaxed));
}
