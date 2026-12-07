//! Penemuan share di LAN lewat UDP broadcast.
//!
//! Setiap PC yang membagikan mengirim beacon tiap 2 detik. PC lain mendengarkan
//! di port yang sama dan menampilkan share yang masih aktif.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::net::UdpSocket;
use tokio::sync::Mutex;

use crate::util::{activity, hostname, now_ms};

pub const DISCOVERY_PORT: u16 = 47823;
const PEER_TTL_MS: u64 = 12_000;
/// Versi 2 menghapus token dari beacon. Versi lama tidak lagi diterima karena
/// tokennya disiarkan terbuka.
const MIN_VERSION: u32 = 2;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Peer {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub folder_name: String,
    pub read_only: bool,
    pub last_seen_ms: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beacon {
    pub app: String,
    pub version: u32,
    pub name: String,
    pub port: u16,
    pub folder_name: String,
    pub read_only: bool,
    pub at_ms: u64,
}

#[derive(Default)]
pub struct DiscoveryState {
    pub peers: Mutex<HashMap<String, Peer>>,
}

pub fn spawn_listener(app: tauri::AppHandle, state: Arc<DiscoveryState>) {
    tauri::async_runtime::spawn(async move {
        let socket = match UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT)).await {
            Ok(value) => value,
            Err(error) => {
                activity(
                    &app,
                    "INFO",
                    format!("Pencarian share di LAN nonaktif: {error}"),
                    "warn",
                    None,
                );
                return;
            }
        };
        let _ = socket.set_broadcast(true);
        let mut buffer = [0u8; 2048];
        loop {
            match tokio::time::timeout(Duration::from_secs(2), socket.recv_from(&mut buffer)).await {
                Ok(Ok((length, from))) => {
                    if let Ok(beacon) = serde_json::from_slice::<Beacon>(&buffer[..length]) {
                        if beacon.app == "r-drive" && beacon.version >= MIN_VERSION {
                            record_peer(&app, &state, beacon, from).await;
                        }
                    }
                }
                Ok(Err(_)) => {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
                Err(_) => {
                    prune(&app, &state).await;
                }
            }
        }
    });
}

async fn record_peer(
    app: &tauri::AppHandle,
    state: &Arc<DiscoveryState>,
    beacon: Beacon,
    from: SocketAddr,
) {
    let host = from.ip().to_string();
    if host.starts_with("127.") || is_local_beacon(&beacon.name, &hostname()) {
        // Beacon dari PC ini sendiri tidak perlu ditampilkan. Broadcast juga
        // kembali ke pengirim lewat alamat LAN, bukan 127.0.0.1.
        return;
    }
    let id = format!("{}:{}", beacon.name, beacon.port);
    let peer = Peer {
        id: id.clone(),
        name: beacon.name,
        host: host.clone(),
        port: beacon.port,
        folder_name: beacon.folder_name,
        read_only: beacon.read_only,
        last_seen_ms: now_ms(),
    };

    let mut guard = state.peers.lock().await;
    let is_new = !guard.contains_key(&id);
    guard.insert(id, peer);
    let snapshot: Vec<Peer> = guard.values().cloned().collect();
    drop(guard);

    if is_new {
        activity(
            app,
            "INFO",
            format!("Share baru terdeteksi dari {host}."),
            "info",
            None,
        );
    }
    emit_peers(app, snapshot);
}

async fn prune(app: &tauri::AppHandle, state: &Arc<DiscoveryState>) {
    let cutoff = now_ms().saturating_sub(PEER_TTL_MS);
    let mut guard = state.peers.lock().await;
    let before = guard.len();
    guard.retain(|_, peer| peer.last_seen_ms >= cutoff);
    let changed = guard.len() != before;
    let snapshot: Vec<Peer> = guard.values().cloned().collect();
    drop(guard);
    if changed {
        activity(app, "INFO", "Daftar share di LAN diperbarui.", "info", None);
        emit_peers(app, snapshot);
    }
}

pub fn emit_peers(app: &tauri::AppHandle, peers: Vec<Peer>) {
    use tauri::Emitter;
    let mut sorted = peers;
    sorted.sort_by(|left, right| left.name.cmp(&right.name));
    let _ = app.emit("rdrive://peers", sorted);
}

fn is_local_beacon(name: &str, local_name: &str) -> bool {
    !name.is_empty() && name.eq_ignore_ascii_case(local_name)
}

#[cfg(test)]
mod tests {
    use super::is_local_beacon;

    #[test]
    fn beacon_from_same_machine_is_ignored() {
        assert!(is_local_beacon("DESKTOP-1", "desktop-1"));
        assert!(is_local_beacon("pc-kantor", "PC-KANTOR"));
        assert!(!is_local_beacon("PC-LAIN", "PC-KANTOR"));
        assert!(!is_local_beacon("", "PC-KANTOR"));
    }
}

pub fn spawn_beacon(
    name: String,
    port: u16,
    folder_name: String,
    read_only: bool,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        let socket = match UdpSocket::bind(("0.0.0.0", 0)).await {
            Ok(value) => value,
            Err(_) => return,
        };
        let _ = socket.set_broadcast(true);
        loop {
            let beacon = Beacon {
                app: "r-drive".to_string(),
                version: 2,
                name: name.clone(),
                port,
                folder_name: folder_name.clone(),
                read_only,
                at_ms: now_ms(),
            };
            if let Ok(payload) = serde_json::to_vec(&beacon) {
                let _ = socket.send_to(&payload, ("255.255.255.255", DISCOVERY_PORT)).await;
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    })
}
