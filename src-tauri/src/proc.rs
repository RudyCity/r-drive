//! Menjalankan perintah sistem tanpa jendela konsol yang berkedip.
//! Modul ini sengaja bebas dari Tauri supaya bisa diuji terpisah.

use std::process::Command;

#[cfg(windows)]
pub fn hide_console(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000);
}

#[cfg(not(windows))]
pub fn hide_console(_command: &mut Command) {}

pub fn run_command(program: &str, args: &[&str]) -> Result<(bool, String), String> {
    let mut command = Command::new(program);
    command.args(args);
    hide_console(&mut command);
    match command.output() {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).to_string();
            let error = String::from_utf8_lossy(&output.stderr).to_string();
            let trimmed_error = error.trim();
            if !trimmed_error.is_empty() {
                if !text.trim().is_empty() {
                    text.push('\n');
                }
                text.push_str(trimmed_error);
            }
            Ok((output.status.success(), text.trim().to_string()))
        }
        Err(error) => Err(error.to_string()),
    }
}
