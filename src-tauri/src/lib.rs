mod dav;
mod discovery;
mod mount;
mod pair;
mod proc;
mod share;
mod util;

use std::sync::Arc;

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    hostname: String,
    addresses: Vec<String>,
    web_client_running: bool,
    web_client_start_type: String,
    backend: String,
    version: String,
    os: String,
}

#[tauri::command]
fn platform_info() -> PlatformInfo {
    PlatformInfo {
        hostname: util::hostname(),
        addresses: util::local_ips(),
        web_client_running: mount::webclient_running(),
        web_client_start_type: mount::webclient_start_type(),
        backend: "tauri".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
    }
}

#[tauri::command]
fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().blocking_pick_folder();
    Ok(picked
        .and_then(|path| path.into_path().ok())
        .map(|value| value.to_string_lossy().to_string()))
}

#[tauri::command]
async fn start_share(
    app: AppHandle,
    state: State<'_, share::ShareState>,
    config: share::ShareConfig,
) -> Result<share::ShareSession, String> {
    share::start(&app, state.inner(), config).await
}

#[tauri::command]
async fn stop_share(app: AppHandle, state: State<'_, share::ShareState>) -> Result<(), String> {
    share::stop(&app, state.inner()).await
}

#[tauri::command]
async fn share_status(
    state: State<'_, share::ShareState>,
) -> Result<Option<share::ShareSession>, String> {
    Ok(share::status(state.inner()).await)
}

#[tauri::command]
async fn list_peers(
    state: State<'_, Arc<discovery::DiscoveryState>>,
) -> Result<Vec<discovery::Peer>, String> {
    let guard = state.peers.lock().await;
    let mut peers: Vec<discovery::Peer> = guard.values().cloned().collect();
    drop(guard);
    peers.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(peers)
}

#[tauri::command]
fn mount_drive(request: mount::MountRequest) -> Result<mount::MountResult, String> {
    Ok(mount::mount(request))
}

#[tauri::command]
fn unmount_drive(request: mount::UnmountRequest) -> Result<mount::MountResult, String> {
    Ok(mount::unmount(request))
}

#[tauri::command]
fn list_mounts() -> Result<Vec<mount::MountRecord>, String> {
    Ok(mount::list())
}

#[tauri::command]
fn enable_webclient() -> Result<mount::MountResult, String> {
    Ok(mount::enable_webclient())
}

#[tauri::command]
fn control_webclient(action: String) -> Result<mount::MountResult, String> {
    Ok(mount::control_webclient(&action))
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    mount::open(&path)
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
async fn pair_peer(host: String, port: u16, code: String) -> Result<String, String> {
    let host = host.trim().to_string();
    let code = code.trim().to_string();
    if host.is_empty() {
        return Err("Alamat PC sumber masih kosong.".to_string());
    }
    if code.len() != 6 || !code.chars().all(|character| character.is_ascii_digit()) {
        return Err("Kode pairing harus 6 angka.".to_string());
    }
    pair::request_token(&host, port, &code).await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(share::ShareState::new())
        .manage(Arc::new(discovery::DiscoveryState::default()))
        .invoke_handler(tauri::generate_handler![
            platform_info,
            pick_folder,
            start_share,
            stop_share,
            share_status,
            list_peers,
            mount_drive,
            unmount_drive,
            list_mounts,
            enable_webclient,
            control_webclient,
            open_path,
            pair_peer
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<Arc<discovery::DiscoveryState>>().inner().clone();
            discovery::spawn_listener(handle, state);

            let show_item = MenuItem::with_id(app, "show", "Buka jendela", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("r-drive")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon().cloned() {
                tray = tray.icon(icon);
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("r-drive gagal dijalankan");
}
