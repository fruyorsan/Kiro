//! Linux stand-in for the Windows "idle freeze" worker.
//!
//! The Windows version inspects WebView2 pages and the system input clock via
//! Win32/WebView2 COM interfaces. GTK/WebKitGTK has no equivalent hooks here,
//! so the mode simply never engages and the audio visualizer keeps its normal
//! behaviour.

#![allow(dead_code)]

use tauri::AppHandle;

pub const SETTING: &str = "kiro-idle-freeze";

pub fn active() -> bool {
    false
}

pub fn wake_now(_app: &AppHandle) {}

pub(crate) fn collect_garbage(_win: &tauri::WebviewWindow) {}

pub fn has_visible_modal_window(_app: &AppHandle) -> bool {
    false
}

pub fn apply_low_memory_all(_app: &AppHandle, _run_gc: bool) {}

pub fn restore_memory_level_global() {}

pub fn init(_app: &AppHandle) {}
