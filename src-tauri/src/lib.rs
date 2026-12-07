mod dav;
mod discovery;
mod mount;
mod pair;
mod proc;
mod share;
mod shell;
mod util;

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State,
};

/// Folder yang dikirim menu klik kanan Explorer sebelum antarmuka siap.
#[derive(Default)]
pub struct ShareInbox(pub Mutex<Vec<String>>);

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
    let session = share::start(&app, state.inner(), config).await?;
    sync_tray(&app, state.inner()).await;
    Ok(session)
}

#[tauri::command]
async fn stop_share(
    app: AppHandle,
    state: State<'_, share::ShareState>,
    port: u16,
) -> Result<(), String> {
    share::stop(&app, state.inner(), port).await?;
    sync_tray(&app, state.inner()).await;
    Ok(())
}

#[tauri::command]
async fn share_status(
    state: State<'_, share::ShareState>,
) -> Result<Vec<share::ShareSession>, String> {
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

#[tauri::command]
fn check_folders(folders: Vec<String>) -> Vec<bool> {
    folders
        .iter()
        .map(|folder| {
            let path = folder.trim();
            !path.is_empty() && std::path::Path::new(path).is_dir()
        })
        .collect()
}

#[tauri::command]
fn shell_menu_enabled() -> bool {
    shell::menu_enabled()
}

#[tauri::command]
fn set_shell_menu(enabled: bool) -> Result<bool, String> {
    shell::set_menu_enabled(enabled)
}

#[tauri::command]
fn notify_missing_folder(app: AppHandle, folder: String) -> Result<(), String> {
    let (title, body) = missing_folder_notice(&folder);
    show_notification(&app, &title, &body, Some(&folder), true)
}

#[tauri::command]
fn notify_message(app: AppHandle, title: String, body: String) -> Result<(), String> {
    show_notification(&app, &title, &body, None, false)
}

#[tauri::command]
fn export_presets(app: AppHandle, contents: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name("r-drive-preset.json")
        .blocking_save_file();
    let Some(path) = picked.and_then(|value| value.into_path().ok()) else {
        return Ok(None);
    };
    std::fs::write(&path, contents)
        .map_err(|error| format!("Preset tidak bisa ditulis: {error}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn import_presets(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(path) = picked.and_then(|value| value.into_path().ok()) else {
        return Ok(None);
    };
    std::fs::read_to_string(&path)
        .map(Some)
        .map_err(|error| format!("Berkas preset tidak bisa dibaca: {error}"))
}

fn show_notification(
    app: &AppHandle,
    title: &str,
    body: &str,
    folder: Option<&str>,
    action: bool,
) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    let mut builder = app.notification().builder().title(title).body(body);
    if let Some(folder) = folder {
        builder = builder.extra("folder", folder.to_string());
    }
    if action {
        builder = builder.action_type_id("rdrive-missing");
    }
    let result = builder.show().map_err(|error| error.to_string());
    match &result {
        Ok(()) => util::activity(app, "SHARE", format!("Notifikasi: {title}"), "info", None),
        Err(error) => util::activity(
            app,
            "SHARE",
            format!("Notifikasi gagal dikirim: {error}"),
            "warn",
            None,
        ),
    }
    result
}

fn missing_folder_notice(folder: &str) -> (String, String) {
    let trimmed = folder.trim();
    let name = std::path::Path::new(trimmed)
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| trimmed.to_string());
    (
        "Folder bagikan tidak ditemukan".to_string(),
        format!("Folder {name} hilang. r-drive tetap berjalan tetapi file di dalamnya tidak bisa dibuka."),
    )
}

fn tray_label(running: usize) -> String {
    if running == 0 {
        "r-drive - belum ada folder berjalan".to_string()
    } else {
        format!("r-drive - {running} folder berjalan")
    }
}

fn tray_status_text(running: usize) -> String {
    if running == 0 {
        "Belum ada folder berjalan".to_string()
    } else {
        format!("{running} folder berjalan")
    }
}

fn refresh_tray(app: &AppHandle, running: usize) {
    let Some(tray) = app.try_state::<tauri::tray::TrayIcon<tauri::Wry>>() else {
        return;
    };
    let tooltip = tray_label(running);
    let Ok(status) = MenuItem::with_id(app, "status", tray_status_text(running), false, None::<&str>)
    else {
        return;
    };
    let Ok(start_all) = MenuItem::with_id(app, "start-all", "Mulai semua folder", true, None::<&str>)
    else {
        return;
    };
    let Ok(stop_all) =
        MenuItem::with_id(app, "stop-all", "Hentikan semua folder", running > 0, None::<&str>)
    else {
        return;
    };
    let Ok(presets) = MenuItem::with_id(app, "presets", "Kelola preset", true, None::<&str>) else {
        return;
    };
    let Ok(show) = MenuItem::with_id(app, "show", "Buka jendela", true, None::<&str>) else {
        return;
    };
    let Ok(quit) = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>) else {
        return;
    };
    if let Ok(menu) = Menu::with_items(
        app,
        &[&status, &start_all, &stop_all, &presets, &show, &quit],
    ) {
        let _ = tray.set_menu(Some(menu));
    }
    let _ = tray.set_tooltip(Some(tooltip));
}

async fn stop_all_from_tray(app: &AppHandle) {
    let state = app.state::<share::ShareState>();
    let count = match share::stop_all(app, state.inner()).await {
        Ok(count) => count,
        Err(error) => {
            util::activity(app, "SHARE", error, "warn", None);
            0
        }
    };
    if count > 0 {
        let _ = show_notification(
            app,
            "Hentikan semua selesai",
            &format!("{count} folder berhenti dibagikan."),
            None,
            false,
        );
    }
    let running = share::status(state.inner()).await.len();
    refresh_tray(app, running);
}

async fn sync_tray(app: &AppHandle, state: &share::ShareState) {
    let running = share::status(state).await.len();
    refresh_tray(app, running);
}

#[tauri::command]
fn take_share_requests(state: State<'_, ShareInbox>) -> Vec<String> {
    let mut guard = state.0.lock().unwrap_or_else(|poison| poison.into_inner());
    std::mem::take(&mut *guard)
}

#[tauri::command]
fn acknowledge_share_request(path: String, state: State<'_, ShareInbox>) {
    let mut guard = state.0.lock().unwrap_or_else(|poison| poison.into_inner());
    guard.retain(|queued| !queued.eq_ignore_ascii_case(&path));
}

#[derive(Debug, PartialEq)]
enum CliAction {
    None,
    Share(String),
    OpenDrive(String),
    UnmountDrive(String),
}

fn parse_cli(args: &[String]) -> CliAction {
    let mut index = 0;
    while index < args.len() {
        let value = args
            .get(index + 1)
            .map(|item| item.trim().trim_matches('"').to_string());
        match args[index].trim() {
            "--share" => {
                if let Some(path) = value.filter(|item| !item.is_empty()) {
                    return CliAction::Share(path);
                }
            }
            "--open-drive" => {
                if let Some(target) = value.filter(|item| !item.is_empty()) {
                    return CliAction::OpenDrive(target);
                }
            }
            "--unmount-drive" => {
                if let Some(target) = value.filter(|item| !item.is_empty()) {
                    return CliAction::UnmountDrive(target);
                }
            }
            _ => {}
        }
        index += 1;
    }
    CliAction::None
}

fn drive_letter(value: &str) -> Option<String> {
    let text = value.trim().trim_matches('"').trim_end_matches('\\');
    let letter = text.trim_end_matches(':');
    let mut chars = letter.chars();
    let character = chars.next()?.to_ascii_uppercase();
    if chars.next().is_some() || !character.is_ascii_uppercase() || character < 'D' {
        return None;
    }
    Some(character.to_string())
}

fn managed_mount(drive: &str) -> bool {
    mount::list()
        .into_iter()
        .any(|record| record.drive == drive && record.unc.contains('@'))
}

fn display_path(path: std::path::PathBuf) -> String {
    let text = path.to_string_lossy().to_string();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text
    }
}

fn folder_from_request(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    match std::fs::canonicalize(trimmed) {
        Ok(path) if path.is_dir() => Some(display_path(path)),
        _ => None,
    }
}

fn queue_share(app: &AppHandle, raw: &str) {
    let Some(path) = folder_from_request(raw) else {
        util::activity(
            app,
            "SHELL",
            format!("Folder {raw} tidak bisa dibuka dari menu klik kanan."),
            "warn",
            None,
        );
        return;
    };
    {
        let inbox = app.state::<ShareInbox>();
        let mut guard = inbox.0.lock().unwrap_or_else(|poison| poison.into_inner());
        if !guard.iter().any(|queued| queued.eq_ignore_ascii_case(&path)) {
            guard.push(path.clone());
        }
    }
    let _ = app.emit("rdrive://share-request", path);
    show_main_window(app);
}

fn open_drive_from_shell(app: &AppHandle, raw: &str) {
    let Some(drive) = drive_letter(raw) else {
        util::activity(app, "SHELL", format!("Drive {raw} tidak dikenali."), "warn", None);
        return;
    };
    if !managed_mount(&drive) {
        util::activity(
            app,
            "SHELL",
            format!("Drive {drive}: bukan drive r-drive yang sedang terpasang."),
            "warn",
            None,
        );
        return;
    }
    match mount::open(&format!("{drive}:\\")) {
        Ok(()) => util::activity(app, "SHELL", format!("Drive {drive}: dibuka."), "info", None),
        Err(error) => util::activity(
            app,
            "SHELL",
            format!("Drive {drive}: tidak bisa dibuka: {error}"),
            "warn",
            None,
        ),
    }
}

fn unmount_drive_from_shell(app: &AppHandle, raw: &str) {
    let Some(drive) = drive_letter(raw) else {
        util::activity(app, "SHELL", format!("Drive {raw} tidak dikenali."), "warn", None);
        return;
    };
    if !managed_mount(&drive) {
        util::activity(
            app,
            "SHELL",
            format!("Drive {drive}: bukan drive r-drive yang sedang terpasang."),
            "warn",
            None,
        );
        return;
    }
    let result = mount::unmount(mount::UnmountRequest { drive });
    util::activity(
        app,
        "MOUNT",
        result.message,
        if result.ok { "ok" } else { "warn" },
        None,
    );
    let _ = app.emit("rdrive://mounts-changed", ());
}

fn run_cli(app: &AppHandle, args: &[String]) {
    match parse_cli(args) {
        CliAction::None => {}
        CliAction::Share(path) => queue_share(app, &path),
        CliAction::OpenDrive(target) => open_drive_from_shell(app, &target),
        CliAction::UnmountDrive(target) => unmount_drive_from_shell(app, &target),
    }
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
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            run_cli(app, &args);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(share::ShareState::new())
        .manage(ShareInbox::default())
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
            check_folders,
            shell_menu_enabled,
            set_shell_menu,
            notify_missing_folder,
            notify_message,
            export_presets,
            import_presets,
            take_share_requests,
            acknowledge_share_request,
            pair_peer
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let args: Vec<String> = std::env::args().skip(1).collect();
            run_cli(&handle, &args);

            let state = app.state::<Arc<discovery::DiscoveryState>>().inner().clone();
            discovery::spawn_listener(handle.clone(), state);

            {
                use tauri_plugin_notification::{Action, ActionType, NotificationExt};
                let _ = app.notification().register_action_types(vec![
                    ActionType::builder("rdrive-missing")
                        .actions(vec![Action::builder("open", "Buka").build()])
                        .build(),
                ]);
                let action_handle = handle.clone();
                let _ = app.notification().on_action(move |action| {
                    let folder = action
                        .notification()
                        .and_then(|notification| notification.extra().get("folder"))
                        .and_then(|value| value.as_str())
                        .map(|value| value.to_string());
                    show_main_window(&action_handle);
                    if let Some(folder) = folder {
                        let _ = action_handle.emit("rdrive://highlight-folder", folder);
                    }
                });
            }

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
                    "start-all" => {
                        let _ = app.emit("rdrive://start-all", ());
                        show_main_window(app);
                    }
                    "stop-all" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            stop_all_from_tray(&handle).await;
                        });
                    }
                    "presets" => {
                        show_main_window(app);
                        let _ = app.emit("rdrive://open-presets", ());
                    }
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
            let tray_icon = tray.build(app)?;
            app.manage(tray_icon);
            refresh_tray(&handle, 0);

            if shell::menu_enabled() {
                if let Err(error) = shell::register() {
                    util::activity(
                        &handle,
                        "SHELL",
                        format!("Menu klik kanan tidak terpasang: {error}"),
                        "warn",
                        None,
                    );
                }
            } else if let Err(error) = shell::unregister() {
                util::activity(
                    &handle,
                    "SHELL",
                    format!("Preferensi menu klik kanan tidak bisa diterapkan: {error}"),
                    "warn",
                    None,
                );
            }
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

#[cfg(test)]
mod tests {
    use super::{
        check_folders, display_path, drive_letter, missing_folder_notice, parse_cli, tray_label,
        tray_status_text, CliAction,
    };
    use std::path::PathBuf;

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn parse_share_ignores_executable_argument() {
        let value = args(&[r"C:\Program Files\r-drive\r-drive.exe", "--share", r"D:\rudy"]);
        assert_eq!(parse_cli(&value), CliAction::Share(r"D:\rudy".to_string()));
    }

    #[test]
    fn parse_drive_actions() {
        assert_eq!(
            parse_cli(&args(&["r-drive.exe", "--open-drive", "G:\\"])),
            CliAction::OpenDrive("G:\\".to_string())
        );
        assert_eq!(
            parse_cli(&args(&["r-drive.exe", "--unmount-drive", "H:"])),
            CliAction::UnmountDrive("H:".to_string())
        );
        assert_eq!(parse_cli(&args(&["--tanpa-aksi"])), CliAction::None);
    }

    #[test]
    fn drive_letter_accepts_explorer_forms() {
        assert_eq!(drive_letter("G:\\"), Some("G".to_string()));
        assert_eq!(drive_letter("G:"), Some("G".to_string()));
        assert_eq!(drive_letter("\"h:\""), Some("H".to_string()));
        assert_eq!(drive_letter("C:\\"), None);
        assert_eq!(drive_letter("GG"), None);
        assert_eq!(drive_letter(""), None);
    }

    #[test]
    fn display_path_strips_extended_prefix() {
        assert_eq!(display_path(PathBuf::from(r"\\?\C:\Users\a")), r"C:\Users\a");
        assert_eq!(
            display_path(PathBuf::from(r"\\?\UNC\server\share")),
            r"\\server\share"
        );
        assert_eq!(display_path(PathBuf::from(r"D:\rudy")), r"D:\rudy");
    }

    #[test]
    fn tray_texts_show_running_count() {
        assert_eq!(tray_label(0), "r-drive - belum ada folder berjalan");
        assert_eq!(tray_label(1), "r-drive - 1 folder berjalan");
        assert_eq!(tray_label(3), "r-drive - 3 folder berjalan");
        assert_eq!(tray_status_text(0), "Belum ada folder berjalan");
        assert_eq!(tray_status_text(2), "2 folder berjalan");
    }

    #[test]
    fn check_folders_marks_missing_path() {
        let existing = std::env::temp_dir();
        let missing = existing.join("rdrive-folder-tidak-ada-9f3c");
        let flags = check_folders(vec![
            existing.to_string_lossy().to_string(),
            missing.to_string_lossy().to_string(),
            String::new(),
        ]);
        assert_eq!(flags, vec![true, false, false]);
    }

    #[test]
    fn missing_folder_notice_uses_folder_name() {
        let (title, body) = missing_folder_notice(r"D:\arsip\kerja");
        assert_eq!(title, "Folder bagikan tidak ditemukan");
        assert!(body.contains("Folder kerja hilang"));
        let (_, drive) = missing_folder_notice("G:\\");
        assert!(drive.contains("Folder G:\\ hilang"));
    }
}
