//! Tauri IPC surface. Exposes high-performance in-process commands
//! for adapter discovery, network scanning, shaping, and host management.

use std::sync::Arc;

use tauri::State;

use crate::adapter::Adapter;
use crate::engine::{Engine, EngineStatus, Host};
use crate::store::{self, HistoryEntry};

pub struct AppState {
    pub engine: Arc<Engine>,
}

type Res<T> = Result<T, String>;

#[tauri::command]
pub fn list_adapters(state: State<'_, AppState>) -> Res<Vec<Adapter>> {
    Ok(state.engine.refresh_adapters())
}

#[tauri::command]
pub fn attach_adapter(state: State<'_, AppState>, pcap_name: String) -> Res<()> {
    state.engine.attach(&pcap_name)
}

#[tauri::command]
pub fn detach_adapter(state: State<'_, AppState>) -> Res<()> {
    state.engine.detach();
    Ok(())
}

#[tauri::command]
pub fn list_devices(state: State<'_, AppState>) -> Res<Vec<Host>> {
    Ok(state.engine.devices())
}

#[tauri::command]
pub fn get_status(state: State<'_, AppState>) -> Res<EngineStatus> {
    state.engine.tick_throughput();
    Ok(state.engine.status())
}

#[tauri::command]
pub fn set_speed(state: State<'_, AppState>, mac: String, speed: u8) -> Res<()> {
    state.engine.set_speed(&mac, speed)
}

#[tauri::command]
pub fn set_lag(
    state: State<'_, AppState>,
    mac: String,
    lag_in: Option<u32>,
    lag_out: Option<u32>,
) -> Res<()> {
    state.engine.set_lag(&mac, lag_in, lag_out)
}

#[tauri::command]
pub fn reset_device(state: State<'_, AppState>, mac: String) -> Res<()> {
    state.engine.reset_target(&mac)
}

#[tauri::command]
pub fn reset_all(state: State<'_, AppState>) -> Res<()> {
    state.engine.reset_all();
    Ok(())
}

#[tauri::command]
pub fn set_lock_new(state: State<'_, AppState>, enabled: bool) -> Res<()> {
    state.engine.set_lock_new(enabled);
    Ok(())
}

#[tauri::command]
pub fn set_defend(state: State<'_, AppState>, enabled: bool) -> Res<()> {
    state.engine.set_defend(enabled);
    Ok(())
}

#[tauri::command]
pub fn rescan(state: State<'_, AppState>) -> Res<()> {
    state.engine.trigger_rescan();
    Ok(())
}

#[tauri::command]
pub fn ping_gateway(state: State<'_, AppState>) -> Res<()> {
    state.engine.bridge_alert()
}

#[tauri::command]
pub fn get_history(limit: Option<usize>) -> Res<Vec<HistoryEntry>> {
    Ok(store::read_history(limit.unwrap_or(200)))
}

#[tauri::command]
pub fn data_directory() -> Res<String> {
    Ok(store::data_dir().to_string_lossy().into_owned())
}
