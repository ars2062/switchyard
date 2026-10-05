// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Elevated TUN supervisor mode (see supervisor.rs): handled before any window/Tauri setup.
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--tun-supervisor") {
        switchyard_lib::supervisor::run(&args[2..]);
    }
    switchyard_lib::run()
}
