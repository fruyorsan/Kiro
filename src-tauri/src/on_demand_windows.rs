
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const SETTINGS: &str = "settings";
pub const CALENDAR: &str = "calendar";
pub const NOTEPAD: &str = "notepad";

static SETTINGS_BUILDING: AtomicBool = AtomicBool::new(false);
static CALENDAR_BUILDING: AtomicBool = AtomicBool::new(false);
static NOTEPAD_BUILDING: AtomicBool = AtomicBool::new(false);

struct Spec {
    label: &'static str,
    url: &'static str,
    title: &'static str,
    width: f64,
    height: f64,
    min_width: f64,
    min_height: f64,
}

const SETTINGS_SPEC: Spec = Spec {
    label: SETTINGS,
    url: "settings.html",
    title: "Settings",
    width: 860.0,
    height: 660.0,
    min_width: 700.0,
    min_height: 520.0,
};

const CALENDAR_SPEC: Spec = Spec {
    label: CALENDAR,
    url: "calendar.html",
    title: "Calendar",
    width: 880.0,
    height: 600.0,
    min_width: 700.0,
    min_height: 480.0,
};

const NOTEPAD_SPEC: Spec = Spec {
    label: NOTEPAD,
    url: "notepad.html",
    title: "Notepad",
    width: 760.0,
    height: 560.0,
    min_width: 480.0,
    min_height: 360.0,
};

fn spec_for(label: &str) -> Option<&'static Spec> {
    match label {
        SETTINGS => Some(&SETTINGS_SPEC),
        CALENDAR => Some(&CALENDAR_SPEC),
        NOTEPAD => Some(&NOTEPAD_SPEC),
        _ => None,
    }
}

fn building_flag(label: &str) -> Option<&'static AtomicBool> {
    match label {
        SETTINGS => Some(&SETTINGS_BUILDING),
        CALENDAR => Some(&CALENDAR_BUILDING),
        NOTEPAD => Some(&NOTEPAD_BUILDING),
        _ => None,
    }
}

fn debug_log(msg: &str) {
    if !cfg!(debug_assertions) {
        return;
    }
    let Ok(path) = std::env::var("KIRO_WINDOW_DEBUG") else {
        return;
    };
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{msg}");
    }
}

fn build(app: &AppHandle, spec: &Spec) -> Option<WebviewWindow> {
    let window = match WebviewWindowBuilder::new(app, spec.label, WebviewUrl::App(spec.url.into()))
        .title(spec.title)
        .inner_size(spec.width, spec.height)
        .min_inner_size(spec.min_width, spec.min_height)
        .decorations(false)
        .transparent(true)
        .resizable(true)
        .maximizable(false)
        .minimizable(true)
        .closable(false)
        .always_on_top(false)
        .visible_on_all_workspaces(false)
        .focused(true)
        .skip_taskbar(false)
        .shadow(true)
        .visible(false)
        .center()
        .build()
    {
        Ok(w) => {
            debug_log(&format!("build ok: {}", spec.label));
            w
        }
        Err(e) => {
            debug_log(&format!("build failed: {} -> {e}", spec.label));
            return None;
        }
    };

    #[cfg(kiro_windows)]
    {
        // The settings page paints its own opaque rounded surface. Applying DWM
        // acrylic on top of WebView2 made the whole panel translucent, so the
        // desktop wallpaper bled through the header as a visible pattern.
        // On Windows 10 (build < 22000), DWM Acrylic causes severe cursor/drag stalls during
        // modal window moves, so keep it strictly Windows 11+.
        if spec.label != SETTINGS && crate::utils::is_windows_11() {
            if let Err(err) = window_vibrancy::apply_acrylic(&window, Some((10, 10, 15, 20))) {
                debug_log(&format!("acrylic unavailable on {}: {err}", spec.label));
            }
        }
    }
    #[cfg(kiro_windows)]
    if let Ok(hwnd) = window.hwnd() {
        crate::active_look::keep_active_look(hwnd);
    }

    let win = window.clone();
    window.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                // Settings and Calendar persist every change immediately, so
                // there is nothing to keep alive once they are closed. Let the
                // window really close: dropping the page lets the shared
                // WebView2 renderer release its heap instead of keeping a
                // hidden tab resident for the rest of the session. Reopening
                // builds a fresh window through `open()`.
                if win.label() == SETTINGS || win.label() == CALENDAR || win.label() == NOTEPAD {
                    // Do not run a forced DevTools GC on the notch/dock renderers
                    // here. This handler used to fire HeapProfiler.collectGarbage
                    // into `main` and `dock` 700 ms after Settings closed (and queue
                    // a trim), which froze the always-on surfaces right as the user
                    // went back to them. Idle freeze already collects when the
                    // machine is actually idle.
                    return;
                }
                api.prevent_close();
                let _ = win.hide();
                crate::idle_freeze::collect_garbage(&win);
                set_memory_level(&win, true);
                set_suspended(&win, true);
                crate::memory_saver::trim_soon();
            }
            tauri::WindowEvent::Focused(true) => {
                crate::memory_saver::mark_interaction();
            }
            _ => {}
        }
    });

    Some(window)
}

pub fn open(app: &AppHandle, label: &str) {
    crate::memory_saver::mark_interaction();
    debug_log(&format!("open requested: {label}"));

    if let Some(win) = app.get_webview_window(label) {
        debug_log(&format!("open existing: {label}"));
        present(&win);
        return;
    }

    let Some(spec) = spec_for(label) else { return };
    let Some(flag) = building_flag(label) else { return };

    if flag.swap(true, Ordering::SeqCst) {
        debug_log(&format!("open skipped, already building: {label}"));
        return;
    }

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        use tauri::Listener;
        let ready = std::sync::Arc::new(tokio::sync::Notify::new());
        let listener_id = if spec.label == SETTINGS {
            let ready_tx = ready.clone();
            Some(app.once("settings-ready", move |_| {
                ready_tx.notify_one();
            }))
        } else {
            None
        };
        if let Some(win) = build(&app, spec) {
            if spec.label == SETTINGS {
                let _ = tokio::time::timeout(
                    std::time::Duration::from_millis(700),
                    ready.notified(),
                )
                .await;
            }
            let win_main = win.clone();
            let _ = app.run_on_main_thread(move || {
                present(&win_main);
            });
            debug_log(&format!("presented: {}", spec.label));
        }
        if let Some(id) = listener_id {
            app.unlisten(id);
        }
        flag.store(false, Ordering::SeqCst);
    });
}

fn present(win: &WebviewWindow) {
    set_suspended(win, false);
    set_memory_level(win, false);
    let shown = win.show();
    let unminimized = win.unminimize();
    let focused = win.set_focus();
    debug_log(&format!(
        "present {}: show={:?} unminimize={:?} focus={:?} visible={:?}",
        win.label(),
        shown.err(),
        unminimized.err(),
        focused.err(),
        win.is_visible()
    ));
    #[cfg(kiro_windows)]
    {
        let _ = win.with_webview(|webview| unsafe {
            let _ = webview.controller().NotifyParentWindowPositionChanged();
        });
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                use windows::Win32::UI::WindowsAndMessaging::{
                    IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
                };
                let _ = ShowWindow(hwnd, SW_SHOW);
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                let _ = SetForegroundWindow(hwnd);
            }
        }
    }
}

pub const PET: &str = "pet";
static PET_BUILDING: AtomicBool = AtomicBool::new(false);

pub const LYRICS: &str = "lyrics";
static LYRICS_BUILDING: AtomicBool = AtomicBool::new(false);
static LYRICS_HIDING_SURFACES: AtomicBool = AtomicBool::new(false);
static LYRICS_HIDDEN_SURFACES: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

pub fn lyrics_hiding_surfaces() -> bool {
    LYRICS_HIDING_SURFACES.load(Ordering::Relaxed)
}

fn lyrics_hidden_list() -> &'static Mutex<Vec<String>> {
    LYRICS_HIDDEN_SURFACES.get_or_init(|| Mutex::new(Vec::new()))
}

fn is_overlay_surface_label(label: &str) -> bool {
    label == "main"
        || label == "dock"
        || label == "pet"
        || label.starts_with("notch-")
        || label.starts_with("dock-")
}

fn hide_surfaces_for_lyrics(app: &AppHandle) {
    let Ok(mut saved) = lyrics_hidden_list().lock() else {
        return;
    };
    if !saved.is_empty() {
        return;
    }
    LYRICS_HIDING_SURFACES.store(true, Ordering::SeqCst);
    for (label, win) in app.webview_windows() {
        if is_overlay_surface_label(&label) && win.is_visible().unwrap_or(false) {
            let _ = win.hide();
            saved.push(label);
        }
    }
}

fn restore_surfaces_after_lyrics(app: &AppHandle) {
    LYRICS_HIDING_SURFACES.store(false, Ordering::SeqCst);
    let labels: Vec<String> = lyrics_hidden_list()
        .lock()
        .map(|mut s| s.drain(..).collect())
        .unwrap_or_default();
    for label in &labels {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.show();
        }
    }
    #[cfg(kiro_windows)]
    {
        crate::services::restore_after_game_boost(app, &labels);
        if crate::state::NATIVE_TASKBAR_HIDDEN.load(Ordering::Relaxed)
            && !crate::utils::keep_taskbar_unhidden()
        {
            crate::utils::set_taskbar_visibility(false, false);
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(160));
                if crate::state::NATIVE_TASKBAR_HIDDEN.load(Ordering::Relaxed)
                    && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed)
                    && !crate::utils::keep_taskbar_unhidden()
                {
                    crate::utils::set_taskbar_visibility(false, false);
                }
            });
        }
    }
    #[cfg(not(kiro_windows))]
    let _ = &labels;
}

pub fn set_lyrics_fullscreen(app: &AppHandle, fullscreen: bool) {
    let app_m = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = app_m.get_webview_window(LYRICS) else {
            if !fullscreen {
                restore_surfaces_after_lyrics(&app_m);
            }
            return;
        };
        if fullscreen {
            hide_surfaces_for_lyrics(&app_m);
            let _ = win.set_fullscreen(true);
            let _ = win.set_always_on_top(true);
            let _ = win.show();
            let _ = win.set_focus();
        } else {
            let _ = win.set_always_on_top(false);
            let _ = win.set_fullscreen(false);
            let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(1080.0, 680.0)));
            let _ = win.center();
            let _ = win.set_focus();
            restore_surfaces_after_lyrics(&app_m);
        }
    });
}

/// Opens the fullscreen animated lyrics window on demand. Closing it truly
/// destroys the WebView so idle RAM/GPU stays zero. Free for all users.
pub fn open_lyrics(app: &AppHandle) {
    crate::memory_saver::mark_interaction();
    if app.get_webview_window(LYRICS).is_some() {
        set_lyrics_fullscreen(app, true);
        return;
    }
    if LYRICS_BUILDING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let built = WebviewWindowBuilder::new(&app, LYRICS, WebviewUrl::App("lyrics.html".into()))
            .title("Kiro Lyrics")
            .inner_size(1280.0, 720.0)
            .min_inner_size(640.0, 420.0)
            .decorations(false)
            .transparent(false)
            .resizable(true)
            .maximizable(true)
            .minimizable(true)
            .closable(true)
            .fullscreen(true)
            .always_on_top(true)
            .visible_on_all_workspaces(false)
            .focused(true)
            .skip_taskbar(false)
            .visible(false)
            .build()
            .ok();
        if let Some(win) = built {
            let app_evt = app.clone();
            win.on_window_event(move |ev| {
                if matches!(ev, tauri::WindowEvent::Destroyed) {
                    restore_surfaces_after_lyrics(&app_evt);
                }
            });
            #[cfg(kiro_windows)]
            if let Ok(hwnd) = win.hwnd() {
                crate::active_look::keep_active_look(hwnd);
                crate::utils::disable_win11_dwm_frame(hwnd);
            }
            let win_main = win.clone();
            let app_main = app.clone();
            let _ = app.run_on_main_thread(move || {
                hide_surfaces_for_lyrics(&app_main);
                present(&win_main);
                let _ = win_main.set_fullscreen(true);
                let _ = win_main.set_always_on_top(true);
            });
        }
        LYRICS_BUILDING.store(false, Ordering::SeqCst);
    });
}

/// Creates the `pet` WebView2 lazily on first use instead of eagerly booting
/// a 4th renderer at startup. Safe to call repeatedly.
pub fn ensure_pet(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(win) = app.get_webview_window(PET) {
        return Some(win);
    }
    if PET_BUILDING.swap(true, Ordering::SeqCst) {
        return None;
    }
    let built = WebviewWindowBuilder::new(app, PET, WebviewUrl::App("pet.html".into()))
        .title("Kiro Pet")
        .inner_size(1.0, 1.0)
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .closable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .build()
        .ok();
    #[cfg(kiro_windows)]
    if let Some(ref win) = built {
        let _ = win.set_ignore_cursor_events(true);
        if let Ok(hwnd) = win.hwnd() {
            crate::active_look::keep_active_look(hwnd);
            crate::utils::disable_win11_dwm_frame(hwnd);
        }
    }
    PET_BUILDING.store(false, Ordering::SeqCst);
    built
}

/// Release a hidden WebView2 (e.g. the pet follow window) so it stops holding
/// a renderer process's worth of memory while it is not on screen.
pub fn suspend_now(win: &WebviewWindow) {
    crate::idle_freeze::collect_garbage(win);
    set_memory_level(win, true);
    set_suspended(win, true);
}

/// Undo [`suspend_now`] before showing the window again.
pub fn resume_now(win: &WebviewWindow) {
    set_suspended(win, false);
    set_memory_level(win, false);
}

fn set_memory_level(win: &WebviewWindow, low: bool) {
    #[cfg(kiro_windows)]
    let _ = win.with_webview(move |webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        // ICoreWebView2_19 (SetMemoryUsageTargetLevel) requires WebView2 Runtime >= 109.
        // On older Windows 10 installs the cast fails silently; log once and skip.
        let Ok(core19) = core.cast::<ICoreWebView2_19>() else {
            #[cfg(debug_assertions)]
            eprintln!("[kiro] WebView2 < 109: memory limiter unavailable");
            return;
        };
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = core19.SetMemoryUsageTargetLevel(level);
    });
    // WebKitGTK has no per-webview memory target level. Windows are still hidden
    // so the compositor can stop rendering them; the flags below keep the shared
    // bookkeeping accurate.
    #[cfg(not(kiro_windows))]
    let _ = (win, low);
}

fn set_suspended(win: &WebviewWindow, suspend: bool) {
    #[cfg(kiro_windows)]
    let _ = win.with_webview(move |webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
        use windows_core::Interface;

        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        // ICoreWebView2_3 (TrySuspend/Resume) requires WebView2 Runtime >= 94.
        // Older runtimes just skip suspend; the memory trimmer still trims the
        // working set so the effect is similar.
        let Ok(core3) = core.cast::<ICoreWebView2_3>() else {
            #[cfg(debug_assertions)]
            eprintln!("[kiro] WebView2 < 94: suspend unavailable");
            return;
        };

        if suspend {
            let _ = core3.TrySuspend(
                &webview2_com::TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(()))),
            );
        } else {
            let _ = core3.Resume();
        }
    });
    #[cfg(not(kiro_windows))]
    let _ = (win, suspend);
}
