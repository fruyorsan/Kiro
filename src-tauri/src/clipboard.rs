use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

/// Suppresses clipboard-history recording until this epoch-ms timestamp.
/// Used during internal selection-copy fallbacks so user history stays clean.
pub static CLIPBOARD_SUPPRESS_UNTIL_MS: AtomicI64 = AtomicI64::new(0);

#[allow(dead_code)]
pub fn suppress_for_ms(ms: i64) {
    let until = crate::utils::get_now_ms().saturating_add(ms.max(0));
    let cur = CLIPBOARD_SUPPRESS_UNTIL_MS.load(Ordering::Relaxed);
    if until > cur {
        CLIPBOARD_SUPPRESS_UNTIL_MS.store(until, Ordering::Relaxed);
    }
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct ClipboardEntry {
    pub id: u64,
    pub text: String,
    pub preview: String,
    pub timestamp_ms: i64,
    pub pinned: bool,
}

static HISTORY: OnceLock<Mutex<Vec<ClipboardEntry>>> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
#[cfg(kiro_windows)]
static LAST_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

const MAX_ENTRIES: usize = 100;
const MAX_TEXT_CHARS: usize = 32_768;

fn history() -> &'static Mutex<Vec<ClipboardEntry>> {
    HISTORY.get_or_init(|| Mutex::new(Vec::with_capacity(MAX_ENTRIES)))
}

fn storage_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("clipboard-history.json"))
}

fn save_entries_to_path(path: &Path, entries: &[ClipboardEntry]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(entries).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    if std::fs::rename(&tmp, path).is_err() {
        std::fs::write(path, &json).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
}

fn load_entries_from_path(path: &Path) -> Vec<ClipboardEntry> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(mut entries) = serde_json::from_str::<Vec<ClipboardEntry>>(&raw) else {
        return Vec::new();
    };
    entries.retain(|e| !e.text.trim().is_empty());
    for entry in &mut entries {
        if entry.text.chars().count() > MAX_TEXT_CHARS {
            entry.text = entry.text.chars().take(MAX_TEXT_CHARS).collect();
        }
        if entry.preview.is_empty() {
            entry.preview = make_preview(&entry.text);
        }
    }
    entries
}

fn persist_history(app: &AppHandle) {
    let Some(path) = storage_path(app) else {
        return;
    };
    let snapshot = history()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let _ = save_entries_to_path(&path, &snapshot);
}

fn load_history(app: &AppHandle) {
    let Some(path) = storage_path(app) else {
        return;
    };
    let loaded = load_entries_from_path(&path);
    if loaded.is_empty() {
        return;
    }
    let max_id = loaded.iter().map(|e| e.id).max().unwrap_or(0);
    if let Ok(mut guard) = history().lock() {
        if guard.is_empty() {
            *guard = loaded;
        }
    }
    NEXT_ID.fetch_max(max_id.saturating_add(1), Ordering::Relaxed);
    let _ = app.emit("clipboard-updated", ());
}

fn evict_excess(entries: &mut Vec<ClipboardEntry>, max_unpinned: usize) {
    while entries.iter().filter(|e| !e.pinned).count() > max_unpinned {
        if let Some(idx) = entries.iter().rposition(|e| !e.pinned) {
            entries.remove(idx);
        } else {
            break;
        }
    }
    // Safety cap in case pinned items alone grow unbounded.
    let hard_cap = max_unpinned.saturating_mul(2);
    while entries.len() > hard_cap {
        entries.pop();
    }
}

fn make_preview(text: &str) -> String {
    let one_line: String = text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let mut chars = one_line.chars();
    let head: String = chars.by_ref().take(84).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
}

fn push_text(app: &AppHandle, text: String) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || text.chars().count() > MAX_TEXT_CHARS {
        return false;
    }

    let now = crate::utils::get_now_ms();
    let mut changed = false;
    if let Ok(mut guard) = history().lock() {
        let mut was_pinned = false;
        if let Some(pos) = guard.iter().position(|e| e.text == text) {
            if pos == 0 {
                return false;
            }
            was_pinned = guard[pos].pinned;
            guard.remove(pos);
        }

        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        let preview = make_preview(&text);
        guard.insert(
            0,
            ClipboardEntry {
                id,
                text,
                preview,
                timestamp_ms: now,
                pinned: was_pinned,
            },
        );

        evict_excess(&mut guard, MAX_ENTRIES);
        changed = true;
    }
    if changed {
        persist_history(app);
        let _ = app.emit("clipboard-updated", ());
    }
    changed
}

#[cfg(kiro_windows)]
pub(crate) unsafe fn read_clipboard_unicode() -> Option<String> {
    use windows::Win32::Foundation::{HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    const CF_UNICODETEXT_ID: u32 = 13;
    if IsClipboardFormatAvailable(CF_UNICODETEXT_ID).is_err() {
        return None;
    }
    if OpenClipboard(None).is_err() {
        return None;
    }
    let text = (|| -> Option<String> {
        let handle: HANDLE = GetClipboardData(CF_UNICODETEXT_ID).ok()?;
        if handle.is_invalid() {
            return None;
        }
        let hglobal = HGLOBAL(handle.0);
        let ptr = GlobalLock(hglobal) as *const u16;
        if ptr.is_null() {
            return None;
        }
        let max_units = (GlobalSize(hglobal) / std::mem::size_of::<u16>()).min(MAX_TEXT_CHARS + 2);
        let mut len = 0usize;
        while len < max_units && *ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        let s = String::from_utf16_lossy(slice);
        let _ = GlobalUnlock(hglobal);
        Some(s)
    })();
    let _ = CloseClipboard();
    text
}

#[cfg(kiro_windows)]
pub(crate) unsafe fn write_clipboard_unicode(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_UNICODETEXT_ID: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * std::mem::size_of::<u16>();

    let hmem: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, byte_len).map_err(|e| e.to_string())?;
    let ptr = GlobalLock(hmem) as *mut u16;
    if ptr.is_null() {
        let _ = GlobalFree(Some(hmem));
        return Err("GlobalLock failed".to_string());
    }
    std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
    let _ = GlobalUnlock(hmem);

    if let Err(e) = OpenClipboard(None) {
        let _ = GlobalFree(Some(hmem));
        return Err(format!("OpenClipboard failed: {e}"));
    }
    let _ = EmptyClipboard();
    let res = SetClipboardData(CF_UNICODETEXT_ID, Some(HANDLE(hmem.0)));
    let _ = CloseClipboard();
    if let Err(e) = res {
        let _ = GlobalFree(Some(hmem));
        return Err(format!("SetClipboardData failed: {e}"));
    }
    LAST_SEQ.store(GetClipboardSequenceNumber(), Ordering::Relaxed);
    Ok(())
}

#[cfg(kiro_windows)]
pub fn start_worker(app: AppHandle) {
    std::thread::Builder::new()
        .name("kiro-clipboard".into())
        .spawn(move || unsafe {
            load_history(&app);
            use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
            let init_seq = GetClipboardSequenceNumber();
            LAST_SEQ.store(init_seq, Ordering::Relaxed);
            if let Some(txt) = read_clipboard_unicode() {
                push_text(&app, txt);
            }

            while !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
                let clip_sleep_ms = if crate::power_mode::battery_lite() { 1400 } else { 600 };
                std::thread::sleep(std::time::Duration::from_millis(clip_sleep_ms));
                if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
                    break;
                }
                let seq = GetClipboardSequenceNumber();
                let prev = LAST_SEQ.load(Ordering::Relaxed);
                if seq != prev {
                    LAST_SEQ.store(seq, Ordering::Relaxed);
                    if crate::utils::get_now_ms() < CLIPBOARD_SUPPRESS_UNTIL_MS.load(Ordering::Relaxed) {
                        continue;
                    }
                    if let Some(txt) = read_clipboard_unicode() {
                        let changed = push_text(&app, txt.clone());
                        if changed {
                            crate::phone_drop::on_pc_clipboard_changed(&txt);
                        }
                    }
                }
            }
        })
        .ok();
}

#[cfg(not(kiro_windows))]
pub fn start_worker(_app: AppHandle) {}

#[tauri::command]
pub fn clipboard_get_history() -> Vec<ClipboardEntry> {
    history()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn clipboard_copy_item(app: AppHandle, id: u64) -> Result<(), String> {
    let text = history()
        .lock()
        .ok()
        .and_then(|g| g.iter().find(|e| e.id == id).map(|e| e.text.clone()))
        .ok_or_else(|| "Clipboard entry not found".to_string())?;

    #[cfg(kiro_windows)]
    unsafe {
        write_clipboard_unicode(&text)?;
    }
    #[cfg(not(kiro_windows))]
    let _ = text;

    let _ = app.emit("clipboard-updated", ());
    Ok(())
}

#[tauri::command]
pub fn clipboard_delete_item(app: AppHandle, id: u64) {
    if let Ok(mut g) = history().lock() {
        g.retain(|e| e.id != id);
    }
    persist_history(&app);
    let _ = app.emit("clipboard-updated", ());
}

#[tauri::command]
pub fn clipboard_toggle_pin(app: AppHandle, id: u64) {
    if let Ok(mut g) = history().lock() {
        if let Some(e) = g.iter_mut().find(|e| e.id == id) {
            e.pinned = !e.pinned;
        }
    }
    persist_history(&app);
    let _ = app.emit("clipboard-updated", ());
}

#[tauri::command]
pub fn clipboard_clear(app: AppHandle) {
    if let Ok(mut g) = history().lock() {
        g.retain(|e| e.pinned);
    }
    persist_history(&app);
    let _ = app.emit("clipboard-updated", ());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persistence_roundtrip_preserves_entries_and_pins() {
        let tmp_dir = std::env::temp_dir().join(format!("kiro-clip-test-{}", std::process::id()));
        let path = tmp_dir.join("clipboard-history.json");
        let long_text = "x".repeat(8192);
        let items = vec![
            ClipboardEntry {
                id: 1,
                text: long_text.clone(),
                preview: make_preview(&long_text),
                timestamp_ms: 1_700_000_000_000,
                pinned: true,
            },
            ClipboardEntry {
                id: 2,
                text: "hello\nworld".into(),
                preview: String::new(),
                timestamp_ms: 1_700_000_000_500,
                pinned: false,
            },
        ];
        save_entries_to_path(&path, &items).expect("save failed");
        let loaded = load_entries_from_path(&path);
        let _ = std::fs::remove_dir_all(&tmp_dir);

        assert_eq!(loaded.len(), 2);
        assert!(loaded[0].pinned);
        assert_eq!(loaded[0].text.len(), 8192);
        assert!(loaded[0].preview.ends_with('…'));
        assert_eq!(loaded[1].preview, "hello world");
    }

    #[test]
    fn eviction_never_drops_pinned_entries() {
        let mut entries = vec![ClipboardEntry {
            id: 1,
            text: "pinned item".into(),
            preview: "pinned item".into(),
            timestamp_ms: 1,
            pinned: true,
        }];
        for i in 2..=125u64 {
            entries.insert(
                0,
                ClipboardEntry {
                    id: i,
                    text: format!("item-{i}"),
                    preview: format!("item-{i}"),
                    timestamp_ms: i as i64,
                    pinned: false,
                },
            );
        }
        evict_excess(&mut entries, MAX_ENTRIES);
        assert!(entries.iter().any(|e| e.id == 1 && e.pinned));
        assert_eq!(entries.iter().filter(|e| !e.pinned).count(), MAX_ENTRIES);
    }
}
