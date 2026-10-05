/// Called from JS as `invoke("port_free", { port })`.
/// Returns true if nothing is bound to 127.0.0.1:<port>.
#[tauri::command]
fn port_free(port: u16) -> bool {
    // Binding only succeeds if the port is unused; the listener is dropped (closed) right away.
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        // Registers our Rust functions so the frontend can invoke them.
        .invoke_handler(tauri::generate_handler![port_free])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
