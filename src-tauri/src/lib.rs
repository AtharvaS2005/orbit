mod files;
mod llm;
mod secrets;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            secrets::set_secret,
            secrets::get_secret,
            secrets::delete_secret,
            files::open_local_path,
            files::reveal_local_path,
            llm::llm_status,
            llm::llm_chat
        ])
        .run(tauri::generate_context!())
        .expect("error while running Orbit");
}
