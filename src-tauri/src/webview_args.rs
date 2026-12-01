
//! Extra Chromium flags for the WebView2 windows.
//!
//! The base set keeps the runtime quiet (no background networking, tiny disk
//! caches) without hobbling the renderer. The old set also forced
//! `--renderer-process-limit=1`, `--enable-low-end-device-mode` and a 1 MB V8
//! nursery to shave RAM. On a multi-window app that is a trap: every Kiro
//! window ends up sharing one renderer main thread, so a busy notch (chat,
//! season animation) freezes the dock, and low-end mode + the tiny nursery
//! add GC and raster stalls on top. That is the "dock stops responding"
//! report. The opt-in "maximum memory saving" mode still appends
//! `--disable-gpu`, which is the real memory lever, and it stays opt-in
//! because it moves compositing to the CPU.

const BASE_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,",
    "InterestFeedContentSuggestions,MediaRouter,OptimizationHints,Translate,",
    "AutofillServerCommunication,CertificateTransparencyComponentUpdater,",
    "SegmentationPlatform,BackgroundFetch ",
    "--autoplay-policy=no-user-gesture-required ",
    "--no-first-run --no-default-browser-check --disable-sync ",
    "--disable-background-networking --disable-component-update ",
    "--disable-domain-reliability --disable-breakpad ",
    "--disk-cache-size=16777216 --media-cache-size=8388608 ",
    "--num-raster-threads=4"
);

const ULTRA_ARGS: &str = " --disable-gpu";

fn settings_file() -> Option<std::path::PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(
        std::path::PathBuf::from(appdata)
            .join("com.fruyorsan.kiro")
            .join("settings.json"),
    )
}

fn read_setting(key: &str) -> Option<serde_json::Value> {
    let path = settings_file()?;
    // Shared reader: tolerates a UTF-8 BOM written by Notepad/PowerShell. A
    // parse failure here silently dropped the GPU/memory flags at startup.
    crate::utils::read_settings_map(&path)?.get(key).cloned()
}

fn flag_enabled(key: &str) -> bool {
    match read_setting(key) {
        Some(serde_json::Value::Bool(b)) => b,
        Some(serde_json::Value::String(s)) => s == "true",
        _ => false,
    }
}

pub fn arguments() -> String {
    let mut args = String::from(BASE_ARGS);
    if flag_enabled("kiro-ram-ultra") {
        args.push_str(ULTRA_ARGS);
    }
    args
}

pub fn apply() {
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some() {
        return;
    }
    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", arguments());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_args_keep_the_wry_defaults() {
        assert!(BASE_ARGS.contains("msWebOOUI"));
        assert!(BASE_ARGS.contains("msPdfOOUI"));
        assert!(BASE_ARGS.contains("msSmartScreenProtection"));
        assert!(BASE_ARGS.contains("--autoplay-policy=no-user-gesture-required"));
    }

    #[test]
    fn feature_list_is_a_single_flag() {
        assert_eq!(BASE_ARGS.matches("--disable-features=").count(), 1);
    }
}
