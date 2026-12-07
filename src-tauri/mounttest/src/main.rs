//! Menguji src/mount.rs apa adanya: pasang, daftar, lalu lepas drive.

#![allow(dead_code)]

// mount.rs memakai crate::dav::random_hex untuk nama skrip UAC. Crate uji ini
// tidak memuat server WebDAV, jadi helper itu disediakan minimal di sini.
mod dav {
    use std::time::{SystemTime, UNIX_EPOCH};

    pub fn random_hex(bytes: usize) -> String {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos() as u64)
            .unwrap_or(0);
        let mut state = nanos ^ (std::process::id() as u64);
        let mut out = String::with_capacity(bytes * 2);
        for _ in 0..bytes {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            out.push_str(&format!("{:02x}", (state >> 33) as u8));
        }
        out
    }
}

#[path = "../../src/proc.rs"]
mod proc;

#[path = "../../src/mount.rs"]
mod mount;

use mount::{MountRequest, UnmountRequest};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let drive = args.get(1).cloned().unwrap_or_else(|| "G".to_string());
    let host = args.get(2).cloned().unwrap_or_else(|| "127.0.0.1".to_string());
    let port: u16 = args.get(3).and_then(|value| value.parse().ok()).unwrap_or(8099);
    let token = args
        .get(4)
        .cloned()
        .unwrap_or_else(|| "tokentest123".to_string());

    println!("== mount test drive={drive} host={host} port={port} token={token}");
    let running = mount::webclient_running();
    let start_type = mount::webclient_start_type();
    println!("webclient_running={running} start_type={start_type}");

    // Jalur "sudah siap" tidak memicu UAC, jadi aman diuji otomatis.
    if running && start_type == "automatic" {
        let ready = mount::enable_webclient();
        println!(
            "enable_webclient (sudah siap) ok={} code={} message={}",
            ready.ok, ready.code, ready.message
        );
    } else {
        println!("enable_webclient dilewati: layanan belum siap otomatis");
    }

    // Validasi aksi salah tidak memicu UAC.
    let bad_action = mount::control_webclient("bogus");
    println!(
        "control_webclient(bogus) ok={} code={}",
        bad_action.ok, bad_action.code
    );

    let mounted = mount::mount(MountRequest {
        drive: drive.clone(),
        host,
        port,
        token,
    });
    println!(
        "mount ok={} code={} message={} unc={:?}",
        mounted.ok, mounted.code, mounted.message, mounted.unc
    );

    let records = mount::list();
    println!("list jumlah={}", records.len());
    for record in &records {
        println!("  drive={} unc={} state={}", record.drive, record.unc, record.state);
    }

    let readable = std::fs::read_dir("G:\\")
        .map(|mut entries| entries.next().is_some())
        .unwrap_or(false);
    println!("drive bisa dibaca={readable}");

    let unmounted = mount::unmount(UnmountRequest {
        drive: drive.clone(),
    });
    println!(
        "unmount ok={} code={} message={}",
        unmounted.ok, unmounted.code, unmounted.message
    );

    let after = mount::list();
    println!("list sesudah lepas jumlah={}", after.len());

    let success = mounted.ok
        && !records.is_empty()
        && readable
        && unmounted.ok
        && after.is_empty()
        && !bad_action.ok
        && bad_action.code == "BAD_ACTION";
    println!("HASIL={}", if success { "PASS" } else { "FAIL" });
    std::process::exit(if success { 0 } else { 1 });
}
