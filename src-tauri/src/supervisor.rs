//! TUN-mode supervisor, run elevated (root / Administrator) as
//! `switchyard --tun-supervisor <sing-box binary> <app data dir> <app pid>`.
//!
//! It runs sing-box on config.json and, once a second:
//! - stops when the app creates `tun.stop` or the app process is gone (quit or crash);
//! - applies config.json changes: SIGHUP hot-reload on macOS/Linux, restart on Windows (no SIGHUP there).
//!   Either way no new password prompt is needed.
//! While it runs, `tun.pid` exists so the app can adopt it after a restart instead of starting another.

use std::fs::{self, File, OpenOptions};
use std::path::Path;
use std::process::{Child, Command};
use std::thread::sleep;
use std::time::Duration;

pub fn run(args: &[String]) -> ! {
    let [bin, dir, app_pid] = args else {
        eprintln!("usage: --tun-supervisor <sing-box> <dir> <app pid>");
        std::process::exit(2);
    };
    let app_pid: u32 = app_pid.parse().unwrap_or(0);
    if std::env::set_current_dir(dir).is_err() {
        std::process::exit(1);
    }
    let _ = fs::remove_file("tun.stop");
    let _ = fs::write("tun.pid", std::process::id().to_string());

    let mut config = fs::read("config.json").unwrap_or_default();
    let mut child = spawn(bin, dir, false).ok();
    while let Some(c) = child.as_mut() {
        sleep(Duration::from_secs(1));
        if Path::new("tun.stop").exists() || !alive(app_pid) {
            stop(c);
            break;
        }
        if let Ok(Some(_)) = c.try_wait() {
            break; // sing-box exited by itself (e.g. a reload failed); the app notices and reports tun.log
        }
        let now = fs::read("config.json").unwrap_or_default();
        if now != config {
            config = now;
            reload(&mut child, bin, dir);
        }
    }
    let _ = fs::remove_file("tun.pid");
    let _ = fs::remove_file("tun.stop");
    std::process::exit(0)
}

/// Starts sing-box with output in tun.log (truncated on the first start, appended on restarts).
/// `-D` also gives it a different command line from the unprivileged instance, so the app's
/// stale-process cleanup leaves it alone.
fn spawn(bin: &str, dir: &str, append: bool) -> std::io::Result<Child> {
    let log: File = OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open("tun.log")?;
    let mut cmd = Command::new(bin);
    cmd.args(["run", "-D", dir, "-c", "config.json"])
        .stdout(log.try_clone()?)
        .stderr(log);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000; // no console window popping up
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
}

#[cfg(unix)]
fn reload(child: &mut Option<Child>, _bin: &str, _dir: &str) {
    if let Some(c) = child {
        // SAFETY: plain kill(2) on our own child's pid.
        unsafe { libc::kill(c.id() as i32, libc::SIGHUP) };
    }
}

#[cfg(windows)]
fn reload(child: &mut Option<Child>, bin: &str, dir: &str) {
    if let Some(c) = child.as_mut() {
        stop(c);
    }
    *child = spawn(bin, dir, true).ok();
}

/// Unix: SIGTERM, so sing-box removes its routes/rules on the way out (SIGKILL could leave Linux
/// policy routing behind). Windows: TerminateProcess; the TUN adapter and its routes go with it.
fn stop(child: &mut Child) {
    #[cfg(unix)]
    // SAFETY: plain kill(2) on our own child's pid.
    unsafe {
        libc::kill(child.id() as i32, libc::SIGTERM)
    };
    #[cfg(windows)]
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(unix)]
fn alive(pid: u32) -> bool {
    // Signal 0 only checks the process exists (we run as root, so permission is never the issue).
    // SAFETY: kill(2) with signal 0 has no effect on the target.
    pid != 0 && unsafe { libc::kill(pid as i32, 0) } == 0
}

#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    // SAFETY: standard Win32 calls; the handle is closed before returning.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(handle, &mut code) != 0;
        CloseHandle(handle);
        ok && code == STILL_ACTIVE as u32
    }
}
