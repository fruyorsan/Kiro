
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{
    EmptyWorkingSet, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, SetProcessInformation, ProcessMemoryPriority,
    MEMORY_PRIORITY, MEMORY_PRIORITY_INFORMATION, MEMORY_PRIORITY_LOW, MEMORY_PRIORITY_NORMAL,
    MEMORY_PRIORITY_VERY_LOW, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION,
    PROCESS_SET_QUOTA,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::WindowsAndMessaging::IsWindow;

// EmptyWorkingSet pushes pages out to the pagefile. Doing that every couple of
// seconds keeps the always-on dock/notch renderers and the GPU process at a
// near-zero working set, so the first hover after idle has to fault hundreds of
// megabytes back in. That shows up as an input stutter, so trim once the app is
// properly idle and then leave it alone for a while.
//
// 20 s (was 10 s): a short break -- reading a page, checking the desktop with
// Win+D -- used to be long enough for a trim, and the return to the notch then
// paid for it in page faults.
// Stage 1 (soft): after SETTLE_MS of quiet (or after closing a heavy window),
// prune dead caches and drop child renderers to MEMORY_PRIORITY_LOW without
// evicting their working sets.
// Stage 2 (deep): only after DEEP_IDLE_MS (5 min) of genuine session idle,
// call EmptyWorkingSet + MEMORY_PRIORITY_VERY_LOW.
// Never evict active WebView2 GPU/renderer pages while the user is still at the
// PC: hovering the notch or dock after a break stays instant with zero page-fault freeze.
const SETTLE_MS: i64 = 90_000;

const KIRO_SOFT_IDLE_MS: i64 = 25_000;

const KIRO_HELPER_TRIM_IDLE_MS: i64 = 40_000;

const HELPER_TRIM_MAX_WS_BYTES: usize = 75 * 1024 * 1024;

const KIRO_SOFT_GC_COOLDOWN_MS: i64 = 180_000;

const DEEP_IDLE_MS: i64 = 300_000;

const RETRIM_MS: i64 = 120_000;

const FORCED_COOLDOWN_MS: i64 = 15_000;

const MEDIA_RETRIM_MS: i64 = 180_000;

// Ceiling for the idle backoff above. Ten minutes still leaves a machine that
// sits at the desktop all afternoon with a trimmed tree, without the constant
// trim/re-fault cycle a flat interval caused.
const RETRIM_MAX_MS: i64 = 600_000;

const STARTUP_GRACE_MS: i64 = 8_000;

static BUSY: AtomicBool = AtomicBool::new(false);

static TRIM_SOON: AtomicBool = AtomicBool::new(false);

static STARTED_AT_MS: AtomicI64 = AtomicI64::new(0);

static LAST_KIRO_INTERACTION_MS: AtomicI64 = AtomicI64::new(0);

/// True while the whole process tree is at MEMORY_PRIORITY_VERY_LOW or LOW. The flag
/// keeps the restore sweep out of the hot path: `mark_interaction` runs on every
/// hover/poll tick, but only the first call after an idle trim touches handles.
static LOW_PRIORITY: AtomicBool = AtomicBool::new(false);

pub fn init() {
    let now = crate::utils::get_now_ms();
    STARTED_AT_MS.store(now, Ordering::Relaxed);
    LAST_KIRO_INTERACTION_MS.store(now, Ordering::Relaxed);
}

pub fn kiro_idle_ms() -> i64 {
    let now = crate::utils::get_now_ms();
    let last = LAST_KIRO_INTERACTION_MS.load(Ordering::Relaxed);
    if last <= 0 {
        0
    } else {
        now.saturating_sub(last)
    }
}

pub fn mark_interaction() {
    LAST_KIRO_INTERACTION_MS.store(crate::utils::get_now_ms(), Ordering::Relaxed);
    TRIM_SOON.store(false, Ordering::Relaxed);
    if LOW_PRIORITY.swap(false, Ordering::Relaxed) {
        std::thread::spawn(|| {
            set_tree_priority(false);
            crate::idle_freeze::restore_memory_level_global();
        });
    }
}

pub fn set_busy(busy: bool) {
    BUSY.store(busy, Ordering::Relaxed);
    // Hovering the notch/dock is the most common wake-up. Restore the tree
    // right here instead of waiting for the next one-second worker tick, so
    // the reveal is not paid for by pages still at VERY_LOW priority.
    if busy {
        mark_interaction();
    }
}

pub fn trim_soon() {
    TRIM_SOON.store(true, Ordering::Relaxed);
}

/// True while the notch/dock is hovered (set by the hover commands).
pub fn is_busy() -> bool {
    BUSY.load(Ordering::Relaxed)
}

/// Milliseconds since the last keyboard/mouse input anywhere in the session
/// (GetLastInputInfo is session-wide; it does not reset on synthetic events).
pub fn system_idle_ms() -> i64 {
    unsafe {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if !GetLastInputInfo(&mut info).as_bool() {
            return i64::MAX;
        }
        let now = windows::Win32::System::SystemInformation::GetTickCount();
        let elapsed = now.wrapping_sub(info.dwTime);
        elapsed as i64
    }
}

fn is_kiro_webview_exe(exe_name: &str) -> bool {
    let lower = exe_name.to_ascii_lowercase();
    lower == "msedgewebview2.exe" || lower == "webview2.exe"
}

fn process_exe_name(entry: &PROCESSENTRY32W) -> String {
    let len = entry
        .szExeFile
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(entry.szExeFile.len());
    String::from_utf16_lossy(&entry.szExeFile[..len])
}

fn tree_pids() -> Vec<u32> {
    let mut pids = Vec::with_capacity(8);
    let me = std::process::id();

    unsafe {
        let snapshot = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) => h,
            Err(_) => return vec![me],
        };
        if snapshot.is_invalid() {
            return vec![me];
        }

        let mut children: std::collections::HashMap<u32, Vec<(u32, String)>> =
            std::collections::HashMap::new();
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                children
                    .entry(entry.th32ParentProcessID)
                    .or_default()
                    .push((entry.th32ProcessID, process_exe_name(&entry)));
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);

        // Only traverse Kiro's own WebView2 children. Apps launched from the
        // dock via ShellExecuteW inherit kiro.exe as parent PID; trimming or
        // lowering memory priority on them throttled user browsers, IDEs and games!
        let mut queue = std::collections::VecDeque::from([me]);
        while let Some(pid) = queue.pop_front() {
            pids.push(pid);
            if let Some(kids) = children.get(&pid) {
                for (kid, exe) in kids {
                    if *kid != pid
                        && is_kiro_webview_exe(exe)
                        && !pids.contains(kid)
                        && queue.len() < 64
                    {
                        queue.push_back(*kid);
                    }
                }
            }
        }
    }

    pids
}

fn trim_pid(pid: u32) -> bool {
    unsafe {
        if pid == std::process::id() {
            return EmptyWorkingSet(GetCurrentProcess()).is_ok();
        }

        let handle: HANDLE = match OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
            false,
            pid,
        ) {
            Ok(h) => h,
            Err(_) => return false,
        };
        let ok = EmptyWorkingSet(handle).is_ok();
        let _ = CloseHandle(handle);
        ok
    }
}

fn trim_tree_pids(pids: &[u32]) -> usize {
    let mut trimmed = 0;
    let me = std::process::id();
    for &pid in pids {
        // Never trim our own process. It owns the low-level mouse and keyboard
        // hooks, and Windows blocks the whole machine's input queue until those
        // callbacks return: paging the hook thread's code out of the working set
        // turns the first mouse movement in a game into a multi-second freeze
        // (the cursor sticks, then jumps). The renderers are the ones holding
        // the hundreds of megabytes; our own process is a few tens.
        if pid == me {
            continue;
        }
        if trim_pid(pid) {
            trimmed += 1;
        }
    }
    trimmed
}

pub fn trim_tree() -> usize {
    let pids = tree_pids();
    trim_tree_pids(&pids)
}

/// Trims only small idle WebView2 helper processes (browser, network, storage,
/// audio, crashpad) while leaving warm renderer and GPU processes resident so
/// hovering stays instant with zero page-fault stutter.
fn trim_idle_helpers(pids: &[u32]) -> usize {
    let me = std::process::id();
    let mut trimmed = 0;
    unsafe {
        for &pid in pids {
            if pid == me {
                continue;
            }
            let Ok(h) = OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
                false,
                pid,
            ) else {
                continue;
            };
            let mut pmc = PROCESS_MEMORY_COUNTERS_EX {
                cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
                ..Default::default()
            };
            let ok_info = K32GetProcessMemoryInfo(
                h,
                &mut pmc as *mut PROCESS_MEMORY_COUNTERS_EX as *mut _,
                pmc.cb,
            )
            .as_bool();
            if ok_info && pmc.WorkingSetSize < HELPER_TRIM_MAX_WS_BYTES {
                if EmptyWorkingSet(h).is_ok() {
                    trimmed += 1;
                }
            }
            let _ = CloseHandle(h);
        }
    }
    trimmed
}

/// Memory priority is the per-process hint Windows' trimmer uses when RAM gets
/// tight. Idle Kiro does not need to compete with the foreground game or app,
/// so the whole tree drops to VERY_LOW once it settles. It is not a hard cap:
/// pages only leave when something else actually needs them, and the next
/// interaction puts every process back to NORMAL.
fn set_priority_pid_level(pid: u32, priority: MEMORY_PRIORITY) -> bool {
    let info = MEMORY_PRIORITY_INFORMATION {
        MemoryPriority: priority,
    };
    let size = std::mem::size_of::<MEMORY_PRIORITY_INFORMATION>() as u32;

    unsafe {
        if pid == std::process::id() {
            return SetProcessInformation(
                GetCurrentProcess(),
                ProcessMemoryPriority,
                &info as *const _ as *const core::ffi::c_void,
                size,
            )
            .is_ok();
        }

        let handle: HANDLE = match OpenProcess(
            PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            pid,
        ) {
            Ok(h) => h,
            Err(_) => return false,
        };
        let ok = SetProcessInformation(
            handle,
            ProcessMemoryPriority,
            &info as *const _ as *const core::ffi::c_void,
            size,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        ok
    }
}

fn set_tree_priority_pids_level(pids: &[u32], priority: MEMORY_PRIORITY) {
    let me = std::process::id();
    for &pid in pids {
        // Same reason as `trim_tree`: the process that owns the input hooks
        // stays at NORMAL memory priority so the hook thread can never be the
        // page the trimmer picks while a game is running.
        if pid == me {
            continue;
        }
        set_priority_pid_level(pid, priority);
    }
}

fn set_tree_priority(low: bool) {
    let pids = tree_pids();
    let level = if low {
        MEMORY_PRIORITY_VERY_LOW
    } else {
        MEMORY_PRIORITY_NORMAL
    };
    set_tree_priority_pids_level(&pids, level);
}

/// Throttle Kiro's entire process tree (kiro.exe + its own WebView2 children)
/// while a fullscreen game owns the display, restoring NORMAL on exit.
pub fn set_tree_game_throttle(on: bool) {
    use windows::Win32::System::Threading::{
        ProcessPowerThrottling, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS,
        NORMAL_PRIORITY_CLASS, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
    };
    let me = std::process::id();
    let pids = tree_pids();
    let prio_class = if on {
        BELOW_NORMAL_PRIORITY_CLASS
    } else {
        NORMAL_PRIORITY_CLASS
    };
    let throttle = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: if on {
            PROCESS_POWER_THROTTLING_EXECUTION_SPEED
        } else {
            0
        },
    };
    for &pid in &pids {
        let mem_level = if !on {
            MEMORY_PRIORITY_NORMAL
        } else if pid == me {
            MEMORY_PRIORITY_LOW
        } else {
            MEMORY_PRIORITY_VERY_LOW
        };
        let mem_info = MEMORY_PRIORITY_INFORMATION {
            MemoryPriority: mem_level,
        };
        unsafe {
            let handle = if pid == me {
                GetCurrentProcess()
            } else {
                match OpenProcess(
                    PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION,
                    false,
                    pid,
                ) {
                    Ok(h) => h,
                    Err(_) => continue,
                }
            };
            let _ = SetPriorityClass(handle, prio_class);
            let _ = SetProcessInformation(
                handle,
                ProcessPowerThrottling,
                &throttle as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            );
            let _ = SetProcessInformation(
                handle,
                ProcessMemoryPriority,
                &mem_info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<MEMORY_PRIORITY_INFORMATION>() as u32,
            );
            if pid != me {
                let _ = CloseHandle(handle);
            }
        }
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct KiroMemoryStats {
    pub working_set_mb: f64,
    pub private_mb: f64,
    pub process_count: usize,
}

pub fn collect_tree_stats() -> KiroMemoryStats {
    let pids = tree_pids();
    let me = std::process::id();
    let mut working_bytes: u64 = 0;
    let mut private_bytes: u64 = 0;
    let mut count: usize = 0;

    unsafe {
        for &pid in &pids {
            let mut pmc = PROCESS_MEMORY_COUNTERS_EX {
                cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
                ..Default::default()
            };
            let ok = if pid == me {
                K32GetProcessMemoryInfo(
                    GetCurrentProcess(),
                    &mut pmc as *mut PROCESS_MEMORY_COUNTERS_EX as *mut _,
                    pmc.cb,
                )
                .as_bool()
            } else if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let r = K32GetProcessMemoryInfo(
                    h,
                    &mut pmc as *mut PROCESS_MEMORY_COUNTERS_EX as *mut _,
                    pmc.cb,
                )
                .as_bool();
                let _ = CloseHandle(h);
                r
            } else {
                false
            };
            if ok {
                working_bytes = working_bytes.saturating_add(pmc.WorkingSetSize as u64);
                private_bytes = private_bytes.saturating_add(pmc.PrivateUsage as u64);
                count += 1;
            }
        }
    }

    KiroMemoryStats {
        working_set_mb: (working_bytes as f64 / (1024.0 * 1024.0) * 10.0).round() / 10.0,
        private_mb: (private_bytes as f64 / (1024.0 * 1024.0) * 10.0).round() / 10.0,
        process_count: count,
    }
}

fn prune_caches() {
    if let Some(cache) = crate::state::THUMBNAIL_CACHE.get() {
        if let Ok(mut guard) = cache.lock() {
            let now = crate::utils::get_now_ms();
            guard.retain(|&hwnd_raw, (_, ts)| {
                now.saturating_sub(*ts) < 300_000
                    && unsafe { IsWindow(Some(HWND(hwnd_raw as *mut _))).as_bool() }
            });
            if guard.len() > 6 {
                let mut entries: Vec<(isize, i64)> =
                    guard.iter().map(|(&k, (_, ts))| (k, *ts)).collect();
                entries.sort_by_key(|&(_, ts)| ts);
                for (old_k, _) in entries.into_iter().take(guard.len() - 6) {
                    guard.remove(&old_k);
                }
            }
            guard.shrink_to_fit();
        }
    }
    if let Some(map) = crate::state::FOCUS_TIMESTAMPS.get() {
        if let Ok(mut guard) = map.lock() {
            guard.retain(|&hwnd_raw, _| {
                unsafe { IsWindow(Some(HWND(hwnd_raw as *mut _))).as_bool() }
            });
            guard.shrink_to_fit();
        }
    }
    crate::attention::prune_dead_windows();
    crate::wallpaper::prune_cache();
}

fn ram_saver_enabled(app: &tauri::AppHandle) -> bool {
    // On by default: a taskbar replacement should not be the reason a game
    // stutters. Users can turn it off in Settings > General.
    crate::utils::get_setting_str(app, "kiro-ram-saver")
        .map(|v| v != "false")
        .unwrap_or(true)
}

pub fn start_reclaim_worker(app: tauri::AppHandle) {
    std::thread::Builder::new()
        .name("kiro-mem".into())
        .spawn(move || {
            let mut last_trim = 0i64;
            let mut soft_done = false;
            let mut helpers_trimmed = false;
            let mut last_soft_gc = 0i64;
            let mut last_forced_trim = 0i64;
            let mut backoff_ms = RETRIM_MS;

            loop {
                std::thread::sleep(Duration::from_millis(1_000));
                if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
                    break;
                }

                let now = crate::utils::get_now_ms();

                if now.saturating_sub(STARTED_AT_MS.load(Ordering::Relaxed)) < STARTUP_GRACE_MS {
                    continue;
                }

                if !ram_saver_enabled(&app) {
                    continue;
                }

                // A fullscreen game owns the screen: do not trim or wake renderers
                // back to NORMAL priority while the game is active.
                if crate::perf::active() {
                    TRIM_SOON.store(false, Ordering::Relaxed);
                    std::thread::sleep(Duration::from_millis(2_000));
                    continue;
                }

                let busy = BUSY.load(Ordering::Relaxed)
                    || crate::state::MENU_IS_OPEN.load(Ordering::Relaxed)
                    || crate::state::DOCK_IS_DRAGGING.load(Ordering::Relaxed)
                    || crate::state::OVERLAY_IN_SPLASH.load(Ordering::Relaxed);

                if busy {
                    soft_done = false;
                    helpers_trimmed = false;
                    mark_interaction();
                    continue;
                }

                let forced = TRIM_SOON.swap(false, Ordering::Relaxed);
                let uptime = now.saturating_sub(STARTED_AT_MS.load(Ordering::Relaxed));
                let idle = system_idle_ms().min(uptime);
                let kiro_idle = kiro_idle_ms().min(uptime);
                let modal_visible = crate::idle_freeze::has_visible_modal_window(&app);

                // Kiro-specific soft reclaim: even while the user is busy in a
                // browser or game, reclaim dead WebView2 caches and lower memory
                // priority once Kiro itself hasn't been touched for 35 seconds.
                // Never evicts working set pages so the next hover stays instant.
                if !forced && kiro_idle >= KIRO_SOFT_IDLE_MS && idle < DEEP_IDLE_MS && !modal_visible {
                    let should_gc = now.saturating_sub(last_soft_gc) >= KIRO_SOFT_GC_COOLDOWN_MS;
                    let should_trim_helpers = !helpers_trimmed && kiro_idle >= KIRO_HELPER_TRIM_IDLE_MS;
                    if !soft_done || should_gc || should_trim_helpers {
                        soft_done = true;
                        if should_gc {
                            last_soft_gc = now;
                        }
                        prune_caches();
                        let pids = tree_pids();
                        set_tree_priority_pids_level(&pids, MEMORY_PRIORITY_LOW);
                        LOW_PRIORITY.store(true, Ordering::Relaxed);
                        crate::idle_freeze::apply_low_memory_all(&app, should_gc);
                        if should_trim_helpers {
                            helpers_trimmed = true;
                            let trimmed = trim_idle_helpers(&pids);
                            crate::diagnostics::log(&format!(
                                "kiro-idle reclaim (helpers): trimmed {trimmed} helper processes"
                            ));
                        } else {
                            crate::diagnostics::log(if should_gc {
                                "kiro-idle reclaim (soft+gc): lowered priority, low memory level & GC"
                            } else {
                                "kiro-idle reclaim (soft): lowered priority & pruned caches"
                            });
                        }
                    }
                    continue;
                }

                if !forced && idle < SETTLE_MS {
                    soft_done = false;
                    helpers_trimmed = false;
                    backoff_ms = RETRIM_MS;
                    continue;
                }

                if idle < DEEP_IDLE_MS {
                    if forced {
                        if now.saturating_sub(last_forced_trim) < FORCED_COOLDOWN_MS {
                            continue;
                        }
                        last_forced_trim = now;
                        prune_caches();
                        continue;
                    }
                    if !soft_done {
                        soft_done = true;
                        prune_caches();
                        let pids = tree_pids();
                        set_tree_priority_pids_level(&pids, MEMORY_PRIORITY_LOW);
                        LOW_PRIORITY.store(true, Ordering::Relaxed);
                        let should_gc = now.saturating_sub(last_soft_gc) >= KIRO_SOFT_GC_COOLDOWN_MS;
                        if should_gc {
                            last_soft_gc = now;
                        }
                        crate::idle_freeze::apply_low_memory_all(&app, should_gc);
                        crate::diagnostics::log(
                            "idle reclaim (soft): lowered priority & pruned caches",
                        );
                    }
                    continue;
                }

                if forced && now.saturating_sub(last_forced_trim) < FORCED_COOLDOWN_MS {
                    continue;
                }

                let retrim = if crate::state::ANY_MEDIA_PLAYING.load(Ordering::Relaxed) {
                    MEDIA_RETRIM_MS
                } else {
                    backoff_ms
                };
                if !forced && now.saturating_sub(last_trim) < retrim {
                    continue;
                }

                last_trim = now;
                if forced {
                    last_forced_trim = now;
                }
                backoff_ms = (backoff_ms * 2).min(RETRIM_MAX_MS);
                prune_caches();
                let pids = tree_pids();
                let trimmed = trim_tree_pids(&pids);
                set_tree_priority_pids_level(&pids, MEMORY_PRIORITY_VERY_LOW);
                LOW_PRIORITY.store(true, Ordering::Relaxed);
                crate::diagnostics::log(&format!(
                    "idle reclaim (deep): trimmed {trimmed} processes"
                ));
            }
        })
        .ok();
}

#[cfg(test)]
mod tests {
    use super::is_kiro_webview_exe;

    #[test]
    fn tree_filter_only_allows_webview2() {
        assert!(is_kiro_webview_exe("msedgewebview2.exe"));
        assert!(is_kiro_webview_exe("MSEDGEWEBVIEW2.EXE"));
        assert!(is_kiro_webview_exe("webview2.exe"));
        assert!(!is_kiro_webview_exe("chrome.exe"));
        assert!(!is_kiro_webview_exe("Code.exe"));
        assert!(!is_kiro_webview_exe("cs2.exe"));
        assert!(!is_kiro_webview_exe("explorer.exe"));
    }
}
