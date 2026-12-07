//! Menu klik kanan Explorer lewat registry HKCU.
//!
//! Tidak butuh izin admin: semua kunci ditulis di HKCU milik pengguna.
//! Perintah yang dipasang:
//! - folder: "Tambah ke r-drive" (`--share "%1"`)
//! - drive: "Buka drive r-drive" (`--open-drive "%1"`)
//! - drive: "Lepas drive r-drive" (`--unmount-drive "%1"`)
//!
//! Verb Drive terpasang untuk semua huruf drive. Aplikasi memeriksa dulu apakah
//! huruf itu benar-benar hasil pemetaan r-drive sebelum membuka atau melepasnya.

use crate::proc::run_command;

const SETTINGS_KEY: &str = r"HKCU\Software\r-drive";
const DISABLED_VALUE: &str = "ShellMenuDisabled";
const MENU_KEYS: [&str; 3] = [
    r"HKCU\Software\Classes\Directory\shell\RDriveShare",
    r"HKCU\Software\Classes\Drive\shell\RDriveOpen",
    r"HKCU\Software\Classes\Drive\shell\RDriveUnmount",
];

pub struct ShellEntry {
    pub class: &'static str,
    pub verb: &'static str,
    pub label: &'static str,
    pub command: String,
}

pub fn entries(exe: &str) -> Vec<ShellEntry> {
    let quoted = format!("\"{exe}\"");
    vec![
        ShellEntry {
            class: "Directory",
            verb: "RDriveShare",
            label: "Tambah ke r-drive",
            command: format!("{quoted} --share \"%1\""),
        },
        ShellEntry {
            class: "Drive",
            verb: "RDriveOpen",
            label: "Buka drive r-drive",
            command: format!("{quoted} --open-drive \"%1\""),
        },
        ShellEntry {
            class: "Drive",
            verb: "RDriveUnmount",
            label: "Lepas drive r-drive",
            command: format!("{quoted} --unmount-drive \"%1\""),
        },
    ]
}

pub fn register() -> Result<(), String> {
    let exe = std::env::current_exe()
        .map_err(|error| format!("Path aplikasi tidak terbaca: {error}"))?;
    let exe = exe.to_string_lossy().to_string();
    let icon = format!("\"{exe}\",0");

    for entry in entries(&exe) {
        let key = menu_key(&entry);
        let command_key = format!("{key}\\command");
        let calls: Vec<Vec<String>> = vec![
            vec!["add".into(), key.clone(), "/ve".into(), "/d".into(), entry.label.into(), "/f".into()],
            vec!["add".into(), key.clone(), "/v".into(), "Icon".into(), "/d".into(), icon.clone(), "/f".into()],
            vec!["add".into(), key, "/v".into(), "Position".into(), "/d".into(), "bottom".into(), "/f".into()],
            vec!["add".into(), command_key, "/ve".into(), "/d".into(), entry.command.clone(), "/f".into()],
        ];
        for args in calls {
            let borrowed: Vec<&str> = args.iter().map(String::as_str).collect();
            let (ok, text) = run_command("reg.exe", &borrowed)
                .map_err(|error| format!("reg.exe tidak bisa dijalankan: {error}"))?;
            if !ok {
                return Err(if text.is_empty() {
                    "Registry menolak menu klik kanan.".to_string()
                } else {
                    text
                });
            }
        }
    }
    Ok(())
}

/// Menghapus ketiga verb. Dipakai saat sakelar menu klik kanan dimatikan.
pub fn unregister() -> Result<(), String> {
    for key in MENU_KEYS {
        let _ = run_command("reg.exe", &["delete", key, "/f"]);
    }
    for key in MENU_KEYS {
        if key_exists(key) {
            return Err(format!("Menu klik kanan masih terpasang di {key}."));
        }
    }
    Ok(())
}

/// Default aktif: nilai penanda hanya ditulis saat menu dimatikan.
pub fn menu_enabled() -> bool {
    match run_command("reg.exe", &["query", SETTINGS_KEY, "/v", DISABLED_VALUE]) {
        Ok((true, text)) => !disabled_marker(&text),
        _ => true,
    }
}

pub fn set_menu_enabled(enabled: bool) -> Result<bool, String> {
    if enabled {
        let _ = run_command(
            "reg.exe",
            &["delete", SETTINGS_KEY, "/v", DISABLED_VALUE, "/f"],
        );
        register()?;
    } else {
        unregister()?;
        let (ok, text) = run_command(
            "reg.exe",
            &[
                "add",
                SETTINGS_KEY,
                "/v",
                DISABLED_VALUE,
                "/t",
                "REG_DWORD",
                "/d",
                "1",
                "/f",
            ],
        )
        .map_err(|error| format!("Preferensi menu tidak bisa disimpan: {error}"))?;
        if !ok {
            return Err(if text.is_empty() {
                "Preferensi menu tidak bisa disimpan.".to_string()
            } else {
                text
            });
        }
    }
    Ok(enabled)
}

fn menu_key(entry: &ShellEntry) -> String {
    format!(
        "HKCU\\Software\\Classes\\{}\\shell\\{}",
        entry.class, entry.verb
    )
}

fn disabled_marker(text: &str) -> bool {
    text.to_uppercase().contains("0X1")
}

fn key_exists(key: &str) -> bool {
    matches!(run_command("reg.exe", &["query", key]), Ok((true, _)))
}

#[cfg(test)]
mod tests {
    use super::{disabled_marker, entries};

    #[test]
    fn share_command_quotes_path_and_placeholder() {
        let entries = entries(r"C:\Program Files\r-drive\r-drive.exe");
        let share = entries
            .iter()
            .find(|entry| entry.verb == "RDriveShare")
            .expect("verb share ada");
        assert_eq!(
            share.command,
            r#""C:\Program Files\r-drive\r-drive.exe" --share "%1""#
        );
        assert_eq!(share.class, "Directory");
    }

    #[test]
    fn drive_commands_use_letter_placeholder() {
        let entries = entries(r"C:\r-drive.exe");
        let open = entries
            .iter()
            .find(|entry| entry.verb == "RDriveOpen")
            .expect("verb buka ada");
        let unmount = entries
            .iter()
            .find(|entry| entry.verb == "RDriveUnmount")
            .expect("verb lepas ada");
        assert_eq!(open.class, "Drive");
        assert!(open.command.ends_with(r#"--open-drive "%1""#));
        assert!(unmount.command.ends_with(r#"--unmount-drive "%1""#));
    }

    #[test]
    fn disabled_marker_reads_dword() {
        assert!(disabled_marker(
            "    ShellMenuDisabled    REG_DWORD    0x1"
        ));
        assert!(!disabled_marker(
            "    ShellMenuDisabled    REG_DWORD    0x0"
        ));
        assert!(!disabled_marker(""));
    }
}
