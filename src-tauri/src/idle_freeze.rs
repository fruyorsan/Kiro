//! Idle freeze: stop paying for animations nobody is looking at.
//!
//! Kiro's always-on surfaces (notch, dock, pet, overlay) are WebView2 pages.
//! Themes, pets and the dock chrome keep infinite CSS animations running every
//! frame, so the GPU process and the renderers stay busy even when the user has
//! not touched the keyboard or mouse for minutes (Task Manager: ~10% GPU
//! process CPU + ~20% GPU + two busy renderers at idle).
//!
//! Once the user has been idle for `ENTER_IDLE_MS` and nothing in Kiro is open
//! or hovered, this worker freezes the page:
//!
//! * injects a small style + script into each always-on webview that pauses
//!   every element currently running an *infinite* CSS animation (and tags
//!   nodes added while idle), so decorative loops stop without freezing
//!   one-shot transitions/entrance animations that a notification or OSD
//!   might need;
//! * drops the audio visualizer (Rust loopback capture + 32 ms FFT + per-frame
//!   React updates in `services.rs`);
//! * asks WebView2 for the low memory usage target level.
//!
//! The first real input, hover, drag, open panel or media/overlay activity
//! wakes everything immediately (same signals the memory saver already uses)
//! and resumes the animations where they left off. Setting
//! `kiro-idle-freeze` to `false` turns the whole thing off.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager};

/// Setting key that allows the user to turn the behaviour off.
pub const SETTING: &str = "kiro-idle-freeze";

/// How long the user has to be away before animations are frozen. Matches the
/// memory saver's settle window so both workers agree on what "idle" means.
const ENTER_IDLE_MS: i64 = 20_000;

/// Poll interval. 500 ms keeps wake-up under half a second after the first
/// mouse movement, which is faster than a hover can travel to the notch/dock.
const TICK_MS: u64 = 500;

/// Do not freeze during the first seconds after launch: the webviews are still
/// loading and the initial entrance animations should be allowed to finish.
const STARTUP_GRACE_MS: i64 = 10_000;

/// The persistent windows that carry the visual load. On-demand panels
/// (settings, calendar, notepad...) are suspended when hidden and only ever
/// visible when the user is actively using them, so they are woken instead.
const ALWAYS_ON: [&str; 4] = ["main", "dock", "overlay", "pet"];

static ACTIVE: AtomicBool = AtomicBool::new(false);

/// True while idle freeze is holding animations paused. Other Rust workers
/// (audio visualizer) check this to skip work nobody can see.
pub fn active() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

fn enabled(app: &AppHandle) -> bool {
    // On by default: this is a pure waste fix, no setup required.
    crate::utils::get_setting_str(app, SETTING)
        .map(|v| v != "false")
        .unwrap_or(true)
}

/// True when the user is doing something that needs live UI right now: hovering
/// the notch/dock, dragging, an open menu or the overlay mid-splash.
///
/// Deliberately does not treat "a Kiro window has focus" or "a panel such as
/// Settings is open" as engagement: those can stay on screen long after the
/// user has walked away, and the system idle clock already tells us whether
/// anyone is actually at the machine. While the user is typing or clicking in
/// a panel the idle clock stays at zero, so the freeze stays off by itself.
fn user_is_engaged() -> bool {
    crate::memory_saver::is_busy()
        || crate::state::MENU_IS_OPEN.load(Ordering::Relaxed)
        || crate::state::DOCK_IS_DRAGGING.load(Ordering::Relaxed)
        || crate::state::OVERLAY_IN_SPLASH.load(Ordering::Relaxed)
}

/// The script is injected with `eval` instead of shipping an event listener in
/// the frontend, so it works in every window (including the pet page, which
/// never imported `perfMode.ts`) and even with an old cached bundle.
///
/// `__STATE__` is replaced with `true` / `false` before evaluation.
const IDLE_JS: &str = r#"(function () {
  var STYLE_ID = "kiro-idle-freeze-style";
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = "html.kiro-idle-freeze .kiro-idle-anim," +
      "html.kiro-idle-freeze .kiro-idle-anim::before," +
      "html.kiro-idle-freeze .kiro-idle-anim::after{" +
      "animation-play-state:paused !important;" +
      "-webkit-animation-play-state:paused !important;}";
    (document.head || document.documentElement).appendChild(s);
  }
  function isInfinite(v) {
    if (!v) return false;
    v = String(v).replace(/\s+/g, "");
    return v === "infinite" || v.indexOf("infinite,") !== -1 || v.indexOf(",infinite") !== -1;
  }
  function loops(el, pseudo) {
    try {
      var cs = getComputedStyle(el, pseudo);
      return !!cs && cs.animationName !== "none" && isInfinite(cs.animationIterationCount);
    } catch (e) { return false; }
  }
  function tag(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.classList.contains("kiro-idle-anim")) return;
    if (loops(el) || loops(el, "::before") || loops(el, "::after")) {
      el.classList.add("kiro-idle-anim");
    }
  }
  function scan(root) {
    if (!root) return;
    if (root.nodeType === 1) tag(root);
    if (!root.querySelectorAll) return;
    var list = root.querySelectorAll("*");
    for (var i = 0; i < list.length; i++) tag(list[i]);
  }
  var state = window.__kiroIdleState || (window.__kiroIdleState = {
    observer: null, rafHooked: false, wakeHooked: false, frozen: false, rafQueue: [], rafNext: -1
  });
  // Any real interaction in this page wakes it immediately, even before the
  // Rust worker's next tick. This also covers a panel that was frozen while
  // visible, hidden again, and reopened after the worker already went back to
  // the normal state: the reopened page would otherwise stay frozen.
  function hookWake() {
    if (state.wakeHooked) return;
    state.wakeHooked = true;
    var wake = function () {
      if (state.frozen) window.__kiroIdleFreeze(false);
    };
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
    window.addEventListener("wheel", wake, { capture: true, passive: true });
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) wake();
    });
  }
  // JS-driven loops are invisible to CSS: the season layer's flakes advance
  // inside requestAnimationFrame and rewrite transform/opacity every frame.
  // Gate rAF while frozen and flush the queued callbacks on wake.
  function hookRaf() {
    if (state.rafHooked) return;
    state.rafOrig = window.requestAnimationFrame.bind(window);
    state.rafCaf = window.cancelAnimationFrame.bind(window);
    state.rafHooked = true;
    window.requestAnimationFrame = function (cb) {
      if (!state.frozen) return state.rafOrig(cb);
      var id = state.rafNext--;
      state.rafQueue.push({ id: id, cb: cb });
      return id;
    };
    window.cancelAnimationFrame = function (id) {
      if (id < 0) {
        for (var k = 0; k < state.rafQueue.length; k++) {
          if (state.rafQueue[k].id === id) { state.rafQueue.splice(k, 1); break; }
        }
        return;
      }
      if (!state.frozen) state.rafCaf(id);
    };
  }
  window.__kiroIdleFreeze = function (on) {
    if (!document.documentElement) return;
    ensureStyle();
    hookWake();
    var rootEl = document.documentElement;
    var i;
    if (on) {
      hookRaf();
      state.frozen = true;
      rootEl.classList.add("kiro-idle-freeze");
      scan(document.body || rootEl);
      if (state.observer) state.observer.disconnect();
      if (window.MutationObserver) {
        state.observer = new MutationObserver(function (records) {
          for (var r = 0; r < records.length; r++) {
            var rec = records[r];
            if (rec.type === "attributes") {
              tag(rec.target);
              continue;
            }
            var added = rec.addedNodes;
            for (var a = 0; a < added.length; a++) scan(added[a]);
          }
        });
        state.observer.observe(rootEl, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class"]
        });
      }
    } else {
      rootEl.classList.remove("kiro-idle-freeze");
      if (state.observer) {
        state.observer.disconnect();
        state.observer = null;
      }
      var marked = document.querySelectorAll(".kiro-idle-anim");
      for (i = 0; i < marked.length; i++) marked[i].classList.remove("kiro-idle-anim");
      if (state.rafHooked) {
        state.frozen = false;
        var queued = state.rafQueue.splice(0);
        for (i = 0; i < queued.length; i++) state.rafOrig(queued[i].cb);
      }
    }
  };
  if (document.documentElement) window.__kiroIdleFreeze(__STATE__);
})();"#;

/// WebView2 memory target level (ICoreWebView2_19, Runtime >= 109): LOW lets
/// the renderers release caches while the user is away; NORMAL restores them.
#[cfg(target_os = "windows")]
fn set_memory_level(win: &tauri::WebviewWindow, low: bool) {
    let _ = win.with_webview(move |webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        let Ok(core19) = core.cast::<ICoreWebView2_19>() else {
            return;
        };
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = core19.SetMemoryUsageTargetLevel(level);
    });
}

#[cfg(not(target_os = "windows"))]
fn set_memory_level(_win: &tauri::WebviewWindow, _low: bool) {}

fn set_active(app: &AppHandle, on: bool) {
    if ACTIVE.swap(on, Ordering::Relaxed) == on {
        return;
    }

    let script = IDLE_JS.replace("__STATE__", if on { "true" } else { "false" });
    for win in app.webview_windows().values() {
        // Hidden on-demand panels (settings, calendar...) are already suspended
        // by `on_demand_windows`; evaluating into them would only wake them up.
        // Visible panels freeze with the always-on surfaces so leaving Settings
        // open on screen no longer keeps the theme burning CPU.
        let always_on = ALWAYS_ON.contains(&win.label());
        if !always_on && !win.is_visible().unwrap_or(false) {
            continue;
        }
        let _ = win.eval(&script);
        set_memory_level(win, on);
    }

    if on {
        crate::diagnostics::log("idle freeze: on");
    } else {
        // Back from idle: raise memory priority before the resumed animations
        // need the pages again (same path as a hover wake-up).
        crate::memory_saver::mark_interaction();
        crate::diagnostics::log("idle freeze: off");
    }
}

pub fn init(app: &AppHandle) {
    let app = app.clone();
    std::thread::Builder::new()
        .name("kiro-idle".into())
        .spawn(move || {
            let started_at = crate::utils::get_now_ms();
            loop {
                std::thread::sleep(Duration::from_millis(TICK_MS));

                if !enabled(&app)
                    || crate::utils::get_now_ms().saturating_sub(started_at) < STARTUP_GRACE_MS
                    || crate::perf::active()
                {
                    set_active(&app, false);
                    continue;
                }

                if user_is_engaged() {
                    set_active(&app, false);
                    continue;
                }

                // System-wide input idle is the source of truth: hovering or
                // scrolling a browser does not touch Kiro, but it does keep
                // this clock below the threshold. Do not fold in the memory
                // saver's `LAST_INTERACTION_MS`: that worker refreshes it every
                // second while the cursor rests near a hot edge or the desktop
                // is in front, which is exactly when the user is away.
                set_active(&app, crate::memory_saver::system_idle_ms() >= ENTER_IDLE_MS);
            }
        })
        .ok();
}
