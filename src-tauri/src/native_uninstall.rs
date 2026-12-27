use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, HANDLE};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Registry::{
    RegDeleteKeyValueW, RegDeleteTreeW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenEventW, OpenProcess, OpenProcessToken, SetEvent, TerminateProcess,
    WaitForSingleObject, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE, SYNCHRONIZATION_ACCESS_RIGHTS,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, IDYES, MB_ICONINFORMATION, MB_ICONQUESTION, MB_OK, MB_TOPMOST, MB_YESNO,
    SW_SHOWNORMAL,
};

use crate::uninstall_registry::{
    desktop_dir, legacy_start_menu_dir, start_menu_programs_dir, wide, UNINSTALL_SUBKEY,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const TITLE: &str = "Kiro";
const SHUTDOWN_EVENT_NAME: &str = "KiroShutdown";

// Files Kiro itself puts in the install folder
const APP_FILES: &[&str] = &[
    "kiro.exe",
    "uninstall.exe",
    ".install-scope",
    "LICENSE.txt",
    "NOTICE.txt",
    "PRIVACY.txt",
    "TERMS.txt",
];

pub fn requested() -> bool {
    let by_arg = std::env::args().skip(1).any(|a| a == "--uninstall");
    let by_name = std::env::current_exe()
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()))
        .is_some_and(|n| n == "uninstall.exe");
    by_arg || by_name
}

fn message(
    text: &str,
    flags: windows::Win32::UI::WindowsAndMessaging::MESSAGEBOX_STYLE,
) -> windows::Win32::UI::WindowsAndMessaging::MESSAGEBOX_RESULT {
    let text_w = wide(text);
    let title_w = wide(TITLE);
    unsafe { MessageBoxW(None, PCWSTR(text_w.as_ptr()), PCWSTR(title_w.as_ptr()), flags | MB_TOPMOST) }
}

pub fn is_elevated() -> bool {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut size = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut _),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

fn relaunch_elevated(exe: &Path) -> bool {
    let exe_w: Vec<u16> = exe.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let verb_w = wide("runas");
    let args_w = wide("--uninstall");
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb_w.as_ptr()),
            PCWSTR(exe_w.as_ptr()),
            PCWSTR(args_w.as_ptr()),
            None,
            SW_SHOWNORMAL,
        )
    };
    (result.0 as isize) > 32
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

fn find_other_kiro_pids() -> Vec<u32> {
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

/// Stops any other running `kiro.exe` instance cleanly using a named shutdown
/// event and Win32 Toolhelp/Wait APIs (no `tasklist`/`taskkill` subprocesses).
/// Returns `true` if a running instance could not be opened due to access denied.
fn stop_running_kiro() -> bool {
    let pids = find_other_kiro_pids();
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
    for pid in find_other_kiro_pids() {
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

fn restore_taskbar_if_left_hidden() {
    let Ok(appdata) = std::env::var("APPDATA") else { return };
    let flag: PathBuf = Path::new(&appdata).join("com.fruyorsan.kiro").join("taskbar_hidden.flag");
    if flag.exists() {
        crate::utils::set_taskbar_visibility(true, true);
        let _ = std::fs::remove_file(&flag);
    }
}

fn remove_shortcuts(all_users: bool) {
    let mut lnks = Vec::new();
    if let Some(d) = start_menu_programs_dir(all_users) { lnks.push(d.join("Kiro.lnk")); }
    if let Some(d) = legacy_start_menu_dir(all_users) { lnks.push(d.join("Kiro.lnk")); }
    if let Some(d) = desktop_dir(all_users) { lnks.push(d.join("Kiro.lnk")); }
    for lnk in lnks {
        let _ = std::fs::remove_file(lnk);
    }
}

fn remove_registry(all_users: bool) {
    unsafe {
        let root = if all_users { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER };
        let subkey_w = wide(UNINSTALL_SUBKEY);
        let _ = RegDeleteTreeW(root, PCWSTR(subkey_w.as_ptr()));
        let install_key = wide(r"Software\fruyorsan\kiro");
        let _ = RegDeleteTreeW(root, PCWSTR(install_key.as_ptr()));

        let run_key = wide(r"Software\Microsoft\Windows\CurrentVersion\Run");
        let approved_key = wide(r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run");
        for name in ["Kiro", "kiro"] {
            let value = wide(name);
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, PCWSTR(run_key.as_ptr()), PCWSTR(value.as_ptr()));
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, PCWSTR(approved_key.as_ptr()), PCWSTR(value.as_ptr()));
        }
    }
}

// True when the folder belongs to Kiro alone and can be removed as a whole
fn is_dedicated_install_dir(dir: &Path) -> bool {
    let Some(name) = dir.file_name().map(|n| n.to_string_lossy().to_lowercase()) else {
        return false;
    };

    // Folder name must identify a Kiro install
    if !name.contains("kiro") {
        return false;
    }

    // Never a drive root
    if dir.parent().is_none() {
        return false;
    }

    // Never the user profile, Desktop or Downloads
    if let Ok(userprofile) = std::env::var("USERPROFILE") {
        let user_path = Path::new(&userprofile);
        if dir == user_path || dir == user_path.join("Desktop") || dir == user_path.join("Downloads") {
            return false;
        }
    }

    true
}

fn same_path(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        std::fs::canonicalize(p)
            .unwrap_or_else(|_| p.to_path_buf())
            .to_string_lossy()
            .to_lowercase()
    };
    norm(a) == norm(b)
}

fn remove_other_app_files(install_dir: &Path, current_exe: &Path) {
    for file_name in APP_FILES {
        let target = install_dir.join(file_name);
        if !target.exists() || same_path(&target, current_exe) {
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

fn schedule_self_delete(self_exe: &Path, dedicated_dir: Option<&Path>) -> bool {
    if is_elevated() {
        schedule_delete_on_reboot(self_exe);
        if let Some(dir) = dedicated_dir {
            schedule_delete_on_reboot(dir);
        }
    }

    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.env("KIRO_CLEANUP_EXE", self_exe);
    if let Some(dir) = dedicated_dir {
        cmd.env("KIRO_CLEANUP_DIR", dir);
    }
    cmd.args(["/C", self_delete_cmd_args(dedicated_dir.is_some())])
        .current_dir(std::env::temp_dir())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .is_ok()
}

pub fn run() {
    let Ok(exe) = std::env::current_exe() else { return };
    let Some(install_dir) = exe.parent().map(Path::to_path_buf) else { return };

    let all_users = crate::uninstall_registry::install_scope(&install_dir).unwrap_or(false);

    if all_users && !is_elevated() {
        if !relaunch_elevated(&exe) {
            message(
                "Kiro was installed for all users, so uninstalling it needs administrator permission.",
                MB_OK | MB_ICONINFORMATION,
            );
        }
        return;
    }

    if message(
        "Uninstall Kiro?\n\nThis removes the app and its shortcuts. Your settings are kept in case you reinstall.",
        MB_YESNO | MB_ICONQUESTION,
    ) != IDYES
    {
        return;
    }

    let denied = stop_running_kiro();
    if denied && !is_elevated() {
        if !relaunch_elevated(&exe) {
            message(
                "Kiro is running with administrator permission. Please close it or run the uninstaller as Administrator.",
                MB_OK | MB_ICONINFORMATION,
            );
        }
        return;
    }

    restore_taskbar_if_left_hidden();
    crate::agent_api::set_hooks(false);
    remove_shortcuts(all_users);
    remove_registry(all_users);
    remove_other_app_files(&install_dir, &exe);

    let dedicated = is_dedicated_install_dir(&install_dir);
    message("Kiro has been uninstalled.", MB_OK | MB_ICONINFORMATION);

    if !schedule_self_delete(&exe, dedicated.then_some(install_dir.as_path())) {
        let text = if dedicated {
            format!(
                "Kiro was unregistered, but its folder couldn't be removed automatically. You can delete it yourself:\n\n{}",
                install_dir.display()
            )
        } else {
            format!(
                "Kiro was unregistered, but its files couldn't be removed automatically. You can delete {} yourself from:\n\n{}",
                APP_FILES.join(", "),
                install_dir.display()
            )
        };
        message(&text, MB_OK | MB_ICONINFORMATION);
    }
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
    fn dedicated_self_delete_uses_plain_rmdir_without_powershell() {
        let cmd = self_delete_cmd_args(true);
        assert!(cmd.contains(r#"del /F /Q "%KIRO_CLEANUP_EXE%""#));
        assert!(cmd.contains(r#"rmdir "%KIRO_CLEANUP_DIR%""#));
        assert!(!cmd.to_lowercase().contains("powershell"));
        assert!(!cmd.to_lowercase().contains("encodedcommand"));
        assert!(!cmd.to_lowercase().contains("runonce"));
        assert!(!cmd.to_lowercase().contains("rd /s"));
        assert!(!cmd.to_lowercase().contains("rmdir /s"));
    }

    #[test]
    fn shared_folder_self_delete_only_deletes_exe() {
        let cmd = self_delete_cmd_args(false);
        assert!(cmd.contains(r#"del /F /Q "%KIRO_CLEANUP_EXE%""#));
        assert!(!cmd.to_lowercase().contains("rmdir"));
        assert!(!cmd.to_lowercase().contains("powershell"));
        assert!(!cmd.to_lowercase().contains("encodedcommand"));
        assert!(!cmd.to_lowercase().contains("runonce"));
    }
}
