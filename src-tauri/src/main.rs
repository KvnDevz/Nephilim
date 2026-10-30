#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adapter;
mod commands;
mod engine;
mod net;
mod oui;
mod pcap;
mod resolver;
mod store;

use std::sync::Arc;

use commands::AppState;
use engine::Engine;

fn main() {
    let engine = Engine::new();
    let setup_engine = Arc::clone(&engine);
    let close_engine = Arc::clone(&engine);

    tauri::Builder::default()
        .manage(AppState {
            engine: Arc::clone(&engine),
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_adapters,
            commands::attach_adapter,
            commands::detach_adapter,
            commands::list_devices,
            commands::get_status,
            commands::set_speed,
            commands::set_lag,
            commands::reset_device,
            commands::reset_all,
            commands::set_lock_new,
            commands::set_defend,
            commands::rescan,
            commands::ping_gateway,
            commands::get_history,
            commands::data_directory,
        ])
        .setup(move |_app| {
            // Populate the adapter list so the picker is ready on first paint.
            setup_engine.refresh_adapters();
            Ok(())
        })
        .on_window_event(move |_window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                // Never leave a poisoned network behind.
                close_engine.detach();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Nephilim");
}
