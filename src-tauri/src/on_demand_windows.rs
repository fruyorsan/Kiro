
use std::sync::atomic::{AtomicBool, Ordering};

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

    #[cfg(target_os = "windows")]
    {
        // The settings page paints its own opaque rounded surface. Applying DWM
        // acrylic on top of WebView2 made the whole panel translucent, so the
        // desktop wallpaper bled through the header as a visible pattern.
        if spec.label != SETTINGS {
            // Acrylic needs Windows 10 1809+ / 11 22H2+. On a build without it
            // the call returns an error (E_INVALIDARG on old 22H2 previews);
            // the window then simply paints its own opaque background, so the
            // failure is logged and ignored rather than propagated.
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
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = win.hide();
            set_memory_level(&win, true);
            set_suspended(&win, true);
            crate::memory_saver::trim_soon();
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
        if let Some(win) = build(&app, spec) {
            present(&win);
            debug_log(&format!("presented: {}", spec.label));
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
    // Forcing a foreground activation needs a Win32 hint that has no equivalent
    // in the X11/Wayland protocols; `set_focus` above is the portable part.
    //
    // `SetForegroundWindow` alone is not enough: Windows refuses it for a
    // process that does not own the foreground, which is exactly the case here
    // (the user clicks the dock, but the dock window is click-through and the
    // real foreground is whatever app they were working in). The message then
    // looks like "Settings never opens" even though the window exists, is
    // visible and has focus - it is simply painted behind the other window.
    //
    // Attaching to the foreground thread's input queue lifts the restriction,
    // and the brief TOPMOST flip raises the window above a normal one. The
    // topmost flag is dropped again right after, so the window keeps behaving
    // like an ordinary app (it must not float over games).
    #[cfg(kiro_windows)]
    if let Ok(hwnd) = win.hwnd() {
        unsafe {
            use windows::Win32::UI::WindowsAndMessaging::{
                BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId,
                SetForegroundWindow, SetWindowPos, ShowWindow, HWND_NOTOPMOST, HWND_TOPMOST,
                SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, SW_SHOW,
            };
            // `AttachThreadInput` lives in the Threading module in this
            // windows-rs version, not in WindowsAndMessaging.
            use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = ShowWindow(hwnd, SW_RESTORE);

            let foreground = GetForegroundWindow();
            let mut fg_pid = 0u32;
            let fg_thread = if foreground.0.is_null() {
                0
            } else {
                GetWindowThreadProcessId(foreground, Some(&mut fg_pid))
            };
            let this_thread = GetCurrentThreadId();
            let attached = fg_thread != 0
                && fg_thread != this_thread
                && AttachThreadInput(this_thread, fg_thread, true).as_bool();

            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            let _ = BringWindowToTop(hwnd);
            let _ = SetForegroundWindow(hwnd);
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_NOTOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );

            if attached {
                let _ = AttachThreadInput(this_thread, fg_thread, false);
            }
        }
    }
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
