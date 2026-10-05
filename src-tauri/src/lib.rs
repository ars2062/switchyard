use tauri::Manager; // brings `app.path()` into scope

/// Called from JS as `invoke("port_free", { port })`.
/// Returns true if nothing is bound to 127.0.0.1:<port>.
#[tauri::command]
fn port_free(port: u16) -> bool {
    // Binding only succeeds if the port is unused; the listener is dropped (closed) right away.
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// The root supervisor script, compiled into the binary so nothing on disk can swap it out.
const TUN_SCRIPT: &str = include_str!("tun.sh");

/// Wraps a string in single quotes for /bin/sh ('it'\''s' style escaping).
#[cfg(target_os = "macos")]
fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// AppleScript that runs `/bin/sh -c args…` in the background, as root if `admin` (password dialog).
/// Redirects + trailing `&` make osascript return right away while the script keeps running.
#[cfg(target_os = "macos")]
fn applescript(args: &[String], admin: bool) -> String {
    let quoted: Vec<String> = args.iter().map(|a| sh_quote(a)).collect();
    let cmd = format!("/bin/sh -c {} > /dev/null 2>&1 &", quoted.join(" "));
    // AppleScript string literal: escape backslashes, then double quotes.
    let lit = cmd.replace('\\', "\\\\").replace('"', "\\\"");
    let suffix = if admin {
        " with administrator privileges"
    } else {
        ""
    };
    format!("do shell script \"{lit}\"{suffix}")
}

/// Called from JS as `invoke("start_tun")`. Starts sing-box as root via the supervisor script,
/// showing the OS password prompt. Lives in Rust (not a shell permission) so the webview can't
/// choose what runs as root: everything here is fixed except our own paths and pid.
#[tauri::command]
fn start_tun(app: tauri::AppHandle) -> Result<(), String> {
    // Bundled sidecars sit next to our executable, without the target-triple suffix.
    let bin = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name("sing-box");
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    // Arguments for `/bin/sh -c SCRIPT NAME $1 $2 $3`.
    let args = [
        TUN_SCRIPT.to_string(),
        "switchyard-tun".to_string(),
        bin.display().to_string(),
        dir.display().to_string(),
        std::process::id().to_string(),
    ];

    #[cfg(target_os = "macos")]
    {
        // Shows the macOS password dialog; returns once it's answered.
        let out = std::process::Command::new("osascript")
            .arg("-e")
            .arg(applescript(&args, true))
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            // e.g. "User canceled." when the dialog is dismissed
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
    }

    #[cfg(target_os = "linux")]
    {
        // pkexec shows the polkit password dialog, then runs the supervisor as root. It stays alive as the
        // supervisor's parent, so reap it on a background thread instead of blocking here.
        let mut child = std::process::Command::new("pkexec")
            .arg("/bin/sh")
            .arg("-c")
            .args(&args)
            .spawn()
            .map_err(|e| e.to_string())?;
        std::thread::spawn(move || child.wait());
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be registered first. Launching Switchyard again focuses this instance instead of starting a
        // second one (which would fight over sing-box); also the way back to a hidden window without a tray.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // Launch-at-login runs us with --autostart, so we start hidden in the tray.
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--autostart"])
                .build(),
        )
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        // Registers our Rust functions so the frontend can invoke them.
        .setup(|app| {
            if std::env::args().any(|a| a == "--autostart") {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide()?;
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![port_free, start_tun])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS: clicking the Dock icon while the window is hidden (closed to tray) brings it back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    /// Runs the real osascript quoting path (minus the admin prompt) with hostile characters.
    #[test]
    fn applescript_passes_args_verbatim() {
        let out = std::env::temp_dir().join(format!("sy-quote-{}", std::process::id()));
        let tricky = r#"it's "quoted" \ $HOME `x`"#.to_string();
        let args = [
            r#"printf '%s|%s' "$1" "$2" > "$3""#.to_string(),
            "name".to_string(),
            tricky.clone(),
            "/Application Support/x".to_string(),
            out.display().to_string(),
        ];
        let status = std::process::Command::new("osascript")
            .arg("-e")
            .arg(super::applescript(&args, false))
            .status()
            .unwrap();
        assert!(status.success());
        std::thread::sleep(std::time::Duration::from_millis(500)); // the command runs in the background
        assert_eq!(
            std::fs::read_to_string(&out).unwrap(),
            format!("{tricky}|/Application Support/x")
        );
        let _ = std::fs::remove_file(out);
    }
}
