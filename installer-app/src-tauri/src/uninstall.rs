use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED};
use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    OpenEventW, OpenProcess, SetEvent, TerminateProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
    PROCESS_TERMINATE, SYNCHRONIZATION_ACCESS_RIGHTS,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const SHUTDOWN_EVENT_NAME: &str = "KiroShutdown";

struct PendingCleanup {
    self_exe: PathBuf,
    dedicated_dir: Option<PathBuf>,
}

static PENDING_CLEANUP: Mutex<Option<PendingCleanup>> = Mutex::new(None);

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn signal_graceful_shutdown() {
    let event_w = wide(SHUTDOWN_EVENT_NAME);
    unsafe {
        // EVENT_MODIFY_STATE (0x0002)
        if let Ok(handle) = OpenEventW(
            SYNCHRONIZATION_ACCESS_RIGHTS(0x0002),
            false,
            PCWSTR(event_w.as_ptr()),
        ) {
            let _ = SetEvent(handle);
            let _ = CloseHandle(handle);
        }
    }
}

fn find_running_kiro_pids() -> Vec<u32> {
    let self_pid = std::process::id();
    let mut pids = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return pids;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if name.eq_ignore_ascii_case("kiro.exe") && entry.th32ProcessID != self_pid {
                    pids.push(entry.th32ProcessID);
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    pids
}

/// Stops any running `kiro.exe` instance cleanly using a named shutdown event
/// and Win32 Toolhelp/Wait APIs (no `tasklist`/`taskkill` subprocesses).
/// Returns `true` if a running instance could not be opened due to access denied.
pub(crate) fn stop_running_kiro() -> bool {
    let pids = find_running_kiro_pids();
    if pids.is_empty() {
        return false;
    }

    signal_graceful_shutdown();

    let deadline = Instant::now() + Duration::from_millis(2500);
    for pid in pids {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                let _ = WaitForSingleObject(handle, remaining.as_millis() as u32);
                let _ = CloseHandle(handle);
            }
        }
    }

    let mut access_denied = false;
    for pid in find_running_kiro_pids() {
        unsafe {
            match OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
                Ok(handle) => {
                    let _ = TerminateProcess(handle, 0);
                    let _ = WaitForSingleObject(handle, 2000);
                    let _ = CloseHandle(handle);
                }
                Err(e) => {
                    if e.code() == windows::core::HRESULT::from_win32(ERROR_ACCESS_DENIED.0) {
                        access_denied = true;
                    }
                }
            }
        }
    }
    access_denied
}

// Files Kiro itself puts in the install folder: the payload is the exe plus the
// licence, notices, sale terms and privacy policy that must ship with it.
const APP_FILES: &[&str] = &[
    "kiro.exe",
    "uninstall.exe",
    ".install-scope",
    "LICENSE.txt",
    "NOTICE.txt",
    "PRIVACY.txt",
    "TERMS.txt",
];

// True when the folder belongs to Kiro alone and can be removed as a whole.
// The installer extracts straight into the picked folder, so it may be shared (e.g. D:\Apps).
fn is_dedicated_install_dir(dir: &Path) -> bool {
    let Some(name) = dir.file_name().map(|n| n.to_string_lossy().to_lowercase()) else {
        return false;
    };

    if !name.contains("kiro") {
        return false;
    }

    if dir.parent().is_none() {
        return false;
    }

    if let Ok(userprofile) = std::env::var("USERPROFILE") {
        let user_path = Path::new(&userprofile);
        if dir == user_path || dir == user_path.join("Desktop") || dir == user_path.join("Downloads") {
            return false;
        }
    }

    true
}

fn norm_path(p: &Path) -> String {
    std::fs::canonicalize(p)
        .unwrap_or_else(|_| p.to_path_buf())
        .to_string_lossy()
        .to_lowercase()
}

fn same_path(a: &Path, b: &Path) -> bool {
    norm_path(a) == norm_path(b)
}

fn remove_app_files(install_dir: &Path, self_exe: Option<&Path>) {
    for file_name in APP_FILES {
        let target = install_dir.join(file_name);
        if !target.exists() {
            continue;
        }
        if self_exe.is_some_and(|exe| same_path(&target, exe)) {
            continue;
        }
        for attempt in 0..10 {
            if std::fs::remove_file(&target).is_ok() || !target.exists() {
                break;
            }
            if attempt < 9 {
                std::thread::sleep(Duration::from_millis(150));
            }
        }
    }
}

fn schedule_delete_on_reboot(path: &Path) {
    let path_w: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    unsafe {
        let _ = MoveFileExW(PCWSTR(path_w.as_ptr()), None, MOVEFILE_DELAY_UNTIL_REBOOT);
    }
}

fn self_delete_cmd_args(dedicated_dir: bool) -> &'static str {
    if dedicated_dir {
        r#"ping 127.0.0.1 -n 3 >nul & del /F /Q "%KIRO_CLEANUP_EXE%" & rmdir "%KIRO_CLEANUP_DIR%""#
    } else {
        r#"ping 127.0.0.1 -n 3 >nul & del /F /Q "%KIRO_CLEANUP_EXE%""#
    }
}

pub fn run_pending_cleanup() {
    let pending = PENDING_CLEANUP.lock().ok().and_then(|mut slot| slot.take());
    let Some(cleanup) = pending else { return };

    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.env("KIRO_CLEANUP_EXE", &cleanup.self_exe);
    if let Some(ref dir) = cleanup.dedicated_dir {
        cmd.env("KIRO_CLEANUP_DIR", dir);
    }
    let _ = cmd
        .args(["/C", self_delete_cmd_args(cleanup.dedicated_dir.is_some())])
        .current_dir(std::env::temp_dir())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

pub fn uninstall(install_dir: &Path, all_users: bool, shortcuts: &[PathBuf]) -> Result<(), String> {
    let denied = stop_running_kiro();
    if denied && !crate::elevate::is_elevated() {
        return Err("Kiro is running with administrator permission. Please close it or run the uninstaller as Administrator.".to_string());
    }

    let exe = crate::payload::app_exe_path(install_dir);
    if exe.is_file() {
        crate::commands::run_agent_hooks(&exe, "remove-hooks");
    }

    for s in shortcuts {
        let _ = std::fs::remove_file(s);
    }

    let _ = crate::registry::remove_uninstall_entry(all_users);

    let self_exe = std::env::current_exe().ok();
    let self_inside_dir = self_exe.as_ref().is_some_and(|p| {
        let dir_norm = norm_path(install_dir);
        let dir_prefix = if dir_norm.ends_with('\\') { dir_norm } else { format!("{dir_norm}\\") };
        norm_path(p).starts_with(&dir_prefix)
    });

    remove_app_files(install_dir, self_exe.as_deref());

    let dedicated = is_dedicated_install_dir(install_dir);
    if self_inside_dir {
        if let Some(self_path) = self_exe {
            let dedicated_dir = dedicated.then(|| install_dir.to_path_buf());
            if crate::elevate::is_elevated() {
                schedule_delete_on_reboot(&self_path);
                if let Some(ref dir) = dedicated_dir {
                    schedule_delete_on_reboot(dir);
                }
            }
            if let Ok(mut slot) = PENDING_CLEANUP.lock() {
                *slot = Some(PendingCleanup { self_exe: self_path, dedicated_dir });
            }
        }
    } else if dedicated {
        // Removes the folder only if empty, so user files are never deleted.
        let _ = std::fs::remove_dir(install_dir);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dedicated_dir_needs_kiro_in_its_name() {
        assert!(is_dedicated_install_dir(Path::new(r"C:\Users\u\AppData\Local\Programs\Kiro")));
        assert!(is_dedicated_install_dir(Path::new(r"D:\Apps\kiro-beta")));
        assert!(!is_dedicated_install_dir(Path::new(r"D:\Apps")));
    }

    #[test]
    fn drive_root_is_never_dedicated() {
        assert!(!is_dedicated_install_dir(Path::new(r"D:\")));
    }

    #[test]
    fn self_delete_has_no_powershell_or_runonce() {
        let dedicated = self_delete_cmd_args(true);
        assert!(dedicated.contains(r#"del /F /Q "%KIRO_CLEANUP_EXE%""#));
        assert!(dedicated.contains(r#"rmdir "%KIRO_CLEANUP_DIR%""#));
        assert!(!dedicated.to_lowercase().contains("powershell"));
        assert!(!dedicated.to_lowercase().contains("encodedcommand"));
        assert!(!dedicated.to_lowercase().contains("runonce"));
        assert!(!dedicated.to_lowercase().contains("rmdir /s"));

        let shared = self_delete_cmd_args(false);
        assert!(shared.contains(r#"del /F /Q "%KIRO_CLEANUP_EXE%""#));
        assert!(!shared.to_lowercase().contains("rmdir"));
    }
}
