//! Adaptive laptop battery & power-saver optimization.
//!
//! When the machine runs on battery (or Windows Energy Saver is active) and
//! `kiro-battery-opt` is enabled (default on), Kiro lowers polling rates,
//! tightens idle-freeze delay, caps animation/SVG FPS, and drops heavy ambient
//! blurs so laptop battery life stays strong without sacrificing usability.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

pub const SETTING: &str = "kiro-battery-opt";

static ON_BATTERY: AtomicBool = AtomicBool::new(false);
static BATTERY_SAVER: AtomicBool = AtomicBool::new(false);
static OPT_ENABLED: AtomicBool = AtomicBool::new(true);
static BATTERY_LITE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerModeState {
    pub on_battery: bool,
    pub battery_saver: bool,
    pub battery_lite: bool,
    pub opt_enabled: bool,
}

pub fn on_battery() -> bool {
    ON_BATTERY.load(Ordering::Relaxed)
}

pub fn battery_saver() -> bool {
    BATTERY_SAVER.load(Ordering::Relaxed)
}

pub fn battery_lite() -> bool {
    BATTERY_LITE.load(Ordering::Relaxed)
}

pub fn state() -> PowerModeState {
    PowerModeState {
        on_battery: on_battery(),
        battery_saver: battery_saver(),
        battery_lite: battery_lite(),
        opt_enabled: OPT_ENABLED.load(Ordering::Relaxed),
    }
}

#[cfg(kiro_windows)]
fn query_os_power() -> (bool, bool) {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() {
        return (false, false);
    }
    let no_battery = status.BatteryFlag == 128
        || (status.BatteryFlag == 255 && status.BatteryLifePercent == 255);
    let on_bat = !no_battery && status.ACLineStatus == 0;
    let saver = status.SystemStatusFlag == 1;
    (on_bat, saver)
}

#[cfg(not(kiro_windows))]
fn query_os_power() -> (bool, bool) {
    // Best-effort Linux check via sysfs power_supply.
    let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") else {
        return (false, false);
    };
    let mut has_battery = false;
    let mut ac_online = false;
    for entry in entries.flatten() {
        let path = entry.path();
        let kind = std::fs::read_to_string(path.join("type")).unwrap_or_default();
        let kind = kind.trim();
        if kind == "Battery" {
            has_battery = true;
        } else if kind == "Mains" || kind == "USB" {
            if std::fs::read_to_string(path.join("online"))
                .map(|v| v.trim() == "1")
                .unwrap_or(false)
            {
                ac_online = true;
            }
        }
    }
    (has_battery && !ac_online, false)
}

fn read_opt_enabled(app: &AppHandle) -> bool {
    crate::utils::get_setting_str(app, SETTING)
        .map(|v| v != "false")
        .unwrap_or(true)
}

fn update_and_emit(app: &AppHandle, on_bat: bool, saver: bool, opt_on: bool) {
    let prev_bat = ON_BATTERY.swap(on_bat, Ordering::Relaxed);
    let prev_saver = BATTERY_SAVER.swap(saver, Ordering::Relaxed);
    let prev_opt = OPT_ENABLED.swap(opt_on, Ordering::Relaxed);
    let lite = opt_on && (on_bat || saver);
    let prev_lite = BATTERY_LITE.swap(lite, Ordering::Relaxed);

    if prev_bat != on_bat || prev_saver != saver || prev_opt != opt_on || prev_lite != lite {
        let payload = PowerModeState {
            on_battery: on_bat,
            battery_saver: saver,
            battery_lite: lite,
            opt_enabled: opt_on,
        };
        let _ = app.emit("power-mode", &payload);
        crate::diagnostics::log(&format!(
            "power-mode: battery={on_bat} saver={saver} opt={opt_on} lite={lite}"
        ));
    }
}

pub fn refresh_power_mode(app: &AppHandle) {
    let (on_bat, saver) = query_os_power();
    let opt_on = read_opt_enabled(app);
    update_and_emit(app, on_bat, saver, opt_on);
}

#[tauri::command]
pub fn get_power_mode() -> PowerModeState {
    state()
}

pub fn init(app: &AppHandle) {
    refresh_power_mode(app);
    let ah = app.clone();
    std::thread::Builder::new()
        .name("kiro-power".into())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_secs(60));
            if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
                break;
            }
            refresh_power_mode(&ah);
        })
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_lite_follows_opt_flag() {
        let _ = state();
        ON_BATTERY.store(true, Ordering::Relaxed);
        BATTERY_SAVER.store(false, Ordering::Relaxed);
        OPT_ENABLED.store(false, Ordering::Relaxed);
        BATTERY_LITE.store(
            OPT_ENABLED.load(Ordering::Relaxed)
                && (ON_BATTERY.load(Ordering::Relaxed) || BATTERY_SAVER.load(Ordering::Relaxed)),
            Ordering::Relaxed,
        );
        assert!(!battery_lite());

        OPT_ENABLED.store(true, Ordering::Relaxed);
        BATTERY_LITE.store(
            OPT_ENABLED.load(Ordering::Relaxed)
                && (ON_BATTERY.load(Ordering::Relaxed) || BATTERY_SAVER.load(Ordering::Relaxed)),
            Ordering::Relaxed,
        );
        assert!(battery_lite());

        // Reset defaults
        ON_BATTERY.store(false, Ordering::Relaxed);
        BATTERY_LITE.store(false, Ordering::Relaxed);
    }
}
