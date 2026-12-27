//! Kiro Drop: QR Phone File Transfer & Live Universal Clipboard.
//!
//! Two modes share one clean notch panel:
//!   1. Free LAN mode (`http://<lan_ip>:<port>/?t=<token>`): works on the same
//!      Wi-Fi / hotspot with zero cloud dependency, streaming up to 512 MB.
//!   2. Lifetime Cloud E2EE mode (`https://kiro-packs-worker.furknn-jpg.workers.dev/d/<roomId>?t=<token>#k=<key>`):
//!      works anywhere (4G/5G / different networks) + live bidirectional
//!      universal clipboard. Room creation is strictly gated by Polar on the
//!      Cloudflare Worker (non-Lifetime keys get HTTP 403), and payloads are
//!      AES-256-GCM encrypted client-side so the server never sees plaintext.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

pub const DROP_WORKER_BASE: &str = "https://kiro-packs-worker.furknn-jpg.workers.dev";
const LAN_IDLE_TIMEOUT: Duration = Duration::from_secs(600); // 10 min
const LAN_MAX_CONNS: usize = 24;
const LAN_MAX_CONNS_PER_IP: usize = 12;
const LAN_MAX_HEAD: usize = 16 * 1024;
const LAN_HEAD_DEADLINE: Duration = Duration::from_secs(5);
const LAN_DL_TICKET_TTL: Duration = Duration::from_secs(180);
const LAN_MAX_UPLOAD_BYTES: u64 = 512 * 1024 * 1024; // 512 MB
const LAN_MAX_SESSION_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GB total per session
const LAN_MAX_SESSION_FILES: usize = 200;
const LAN_MAX_TEXT_BYTES: usize = 32 * 1024;
const LAN_AUTH_FAIL_LIMIT: u32 = 10;
const LAN_AUTH_FAIL_WINDOW: Duration = Duration::from_secs(60);
const CLOUD_MAX_FILE_BYTES: u64 = 15 * 1024 * 1024; // 15 MB
const CLOUD_MAX_CLIP_BYTES: usize = 60 * 1024; // 60 KB
const APPROVAL_TTL: Duration = Duration::from_secs(90);
const REMOTE_RATE_LIMIT: usize = 25;
const REMOTE_RATE_WINDOW: Duration = Duration::from_secs(10);
const REMOTE_CMD_MAX_AGE_MS: i64 = 45_000;
const REMOTE_MAX_BODY_BYTES: u64 = 512;
const PAIR_MAX_BODY_BYTES: u64 = 512;

static LAN_ACTIVE_CONNS: AtomicUsize = AtomicUsize::new(0);
static NEXT_ITEM_ID: AtomicU64 = AtomicU64::new(1);
static CLOUD_LIVE_CLIPBOARD: AtomicBool = AtomicBool::new(false);
static CLOUD_START_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn cloud_start_lock() -> &'static tokio::sync::Mutex<()> {
    CLOUD_START_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn is_valid_drop_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 64
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

struct ActiveConnGuard {
    ip: IpAddr,
    per_ip: Arc<Mutex<HashMap<IpAddr, usize>>>,
}

impl Drop for ActiveConnGuard {
    fn drop(&mut self) {
        LAN_ACTIVE_CONNS.fetch_sub(1, Ordering::SeqCst);
        if let Ok(mut map) = self.per_ip.lock() {
            if let Some(count) = map.get_mut(&self.ip) {
                if *count <= 1 {
                    map.remove(&self.ip);
                } else {
                    *count -= 1;
                }
            }
        }
    }
}

fn check_and_record_auth_fail(
    map: &Mutex<HashMap<IpAddr, (u32, Instant)>>,
    ip: IpAddr,
    failed: bool,
) -> bool {
    let Ok(mut guard) = map.lock() else { return true };
    let now = Instant::now();
    if let Some((count, since)) = guard.get_mut(&ip) {
        if now.duration_since(*since) > LAN_AUTH_FAIL_WINDOW {
            *count = 0;
            *since = now;
        }
        if !failed {
            guard.remove(&ip);
            return true;
        }
        *count = count.saturating_add(1);
        return *count < LAN_AUTH_FAIL_LIMIT;
    }
    if failed {
        guard.insert(ip, (1, now));
    }
    true
}

fn is_auth_blocked(map: &Mutex<HashMap<IpAddr, (u32, Instant)>>, ip: IpAddr) -> bool {
    let Ok(guard) = map.lock() else { return false };
    if let Some(&(count, since)) = guard.get(&ip) {
        if since.elapsed() <= LAN_AUTH_FAIL_WINDOW && count >= LAN_AUTH_FAIL_LIMIT {
            return true;
        }
    }
    false
}

static LAN_STATE: OnceLock<Mutex<Option<LanSession>>> = OnceLock::new();
static CLOUD_STATE: OnceLock<Mutex<Option<CloudSession>>> = OnceLock::new();
static LAST_REMOTE_CLIP: OnceLock<Mutex<Option<(String, Instant)>>> = OnceLock::new();
static CLOUD_HTTP: OnceLock<reqwest::Client> = OnceLock::new();

fn lan_store() -> &'static Mutex<Option<LanSession>> {
    LAN_STATE.get_or_init(|| Mutex::new(None))
}

fn cloud_store() -> &'static Mutex<Option<CloudSession>> {
    CLOUD_STATE.get_or_init(|| Mutex::new(None))
}

fn last_remote_clip() -> &'static Mutex<Option<(String, Instant)>> {
    LAST_REMOTE_CLIP.get_or_init(|| Mutex::new(None))
}

fn cloud_http() -> Result<&'static reqwest::Client, String> {
    if let Some(c) = CLOUD_HTTP.get() {
        return Ok(c);
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| format!("http_client_error: {e}"))?;
    let _ = CLOUD_HTTP.set(client);
    CLOUD_HTTP
        .get()
        .ok_or_else(|| "http_client_error".to_string())
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropSharedFile {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropReceivedItem {
    pub id: String,
    pub kind: String, // "file" | "text"
    pub name: String,
    pub path: Option<String>,
    pub text: Option<String>,
    pub size: u64,
    pub from: String, // "phone" | "pc"
    pub mode: String, // "lan" | "cloud"
    pub timestamp_ms: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalInfo {
    pub mode: String, // "lan" | "cloud"
    pub device: String,
    pub peer: String,
    pub code: String,
    pub requested_at_ms: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ApprovalStatus {
    None,
    Pending,
    Approved,
    Rejected,
}

struct LanPairingState {
    status: ApprovalStatus,
    session_token: Option<String>,
    bound_ip: Option<IpAddr>,
    device: Option<String>,
    code: Option<String>,
    requested_at: Option<Instant>,
    requested_at_ms: i64,
}

impl Default for LanPairingState {
    fn default() -> Self {
        Self {
            status: ApprovalStatus::None,
            session_token: None,
            bound_ip: None,
            device: None,
            code: None,
            requested_at: None,
            requested_at_ms: 0,
        }
    }
}

struct CloudPairingState {
    status: ApprovalStatus,
    device: Option<String>,
    code: Option<String>,
    requested_at: Option<Instant>,
    requested_at_ms: i64,
}

impl Default for CloudPairingState {
    fn default() -> Self {
        Self {
            status: ApprovalStatus::None,
            device: None,
            code: None,
            requested_at: None,
            requested_at_ms: 0,
        }
    }
}

#[derive(Default)]
struct RemoteRateLimiter {
    hits: Vec<Instant>,
}

impl RemoteRateLimiter {
    fn allow(&mut self, now: Instant) -> bool {
        self.hits
            .retain(|t| now.saturating_duration_since(*t) <= REMOTE_RATE_WINDOW);
        if self.hits.len() >= REMOTE_RATE_LIMIT {
            return false;
        }
        self.hits.push(now);
        true
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSessionInfo {
    pub active: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
    pub qr_svg: String,
    pub qr_consumed: bool,
    pub phone_connected: bool,
    pub paired_device: Option<String>,
    pub remote_approved: bool,
    pub pending_approval: Option<PendingApprovalInfo>,
    pub shared_files: Vec<DropSharedFile>,
    pub recent: Vec<DropReceivedItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSessionInfo {
    pub active: bool,
    pub room_id: String,
    pub share_url: String,
    pub qr_svg: String,
    pub expires_at: i64,
    pub live_clipboard: bool,
    pub paired_device: Option<String>,
    pub remote_approved: bool,
    pub pending_approval: Option<PendingApprovalInfo>,
    pub recent: Vec<DropReceivedItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneDropSnapshot {
    pub lan: Option<LanSessionInfo>,
    pub cloud: Option<CloudSessionInfo>,
    pub downloads_dir: String,
}

type DownloadTicketMap = Arc<Mutex<HashMap<String, (String, IpAddr, Instant)>>>;

struct LanSession {
    url: Arc<Mutex<String>>,
    lan_ip: String,
    port: u16,
    qr_svg: Arc<Mutex<String>>,
    pair_key: Arc<Mutex<Option<String>>>,
    pairing: Arc<Mutex<LanPairingState>>,
    download_tickets: DownloadTicketMap,
    phone_connected: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    last_activity: Arc<Mutex<Instant>>,
    shared_files: Arc<Mutex<Vec<DropSharedFile>>>,
    shared_texts: Arc<Mutex<Vec<(String, String, i64)>>>, // (id, text, ts)
    recent: Arc<Mutex<Vec<DropReceivedItem>>>,
}

struct CloudSession {
    room_id: String,
    room_token: String,
    aes_key: [u8; 32],
    share_url: String,
    qr_svg: String,
    expires_at: i64,
    pairing: Arc<Mutex<CloudPairingState>>,
    stop: Arc<AtomicBool>,
    recent: Arc<Mutex<Vec<DropReceivedItem>>>,
    app: AppHandle,
}

// ---------------------------------------------------------------------------
// Crypto, Validation & Helpers
// ---------------------------------------------------------------------------

fn random_bytes<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0u8; N];
    #[cfg(kiro_windows)]
    {
        use windows::Win32::Security::Cryptography::{
            BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        };
        unsafe { BCryptGenRandom(None, &mut bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }
            .ok()
            .map_err(|_| "rng_failed".to_string())?;
    }
    #[cfg(not(kiro_windows))]
    {
        let mut f = File::open("/dev/urandom").map_err(|e| format!("rng_failed: {e}"))?;
        f.read_exact(&mut bytes)
            .map_err(|e| format!("rng_failed: {e}"))?;
    }
    Ok(bytes)
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let left = a.as_bytes();
    let right = b.as_bytes();
    let mut diff = left.len() ^ right.len();
    let max = left.len().max(right.len());
    for i in 0..max {
        diff |= (*left.get(i).unwrap_or(&0) ^ *right.get(i).unwrap_or(&0)) as usize;
    }
    diff == 0
}

pub fn is_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback() || v4.is_private() || v4.is_link_local()
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_lan_ip(IpAddr::V4(mapped));
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback() || (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

fn is_windows_reserved_stem(stem: &str) -> bool {
    let lower = stem.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
    )
}

pub fn sanitize_upload_filename(raw: &str) -> String {
    // Strip any directory components (POSIX and Windows).
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("file")
        .trim();
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            other => other,
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_string();
    let cleaned = if cleaned.is_empty() || cleaned == ".." {
        "file".to_string()
    } else {
        cleaned
    };

    // Split stem/ext to keep extension when truncating and guard reserved names.
    let (mut stem, ext) = match cleaned.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && !e.is_empty() && e.len() <= 16 => {
            (s.to_string(), format!(".{e}"))
        }
        _ => (cleaned, String::new()),
    };
    if stem.chars().count() > 100 {
        stem = stem.chars().take(100).collect();
    }
    stem = stem.trim_end_matches([' ', '.']).to_string();
    if stem.is_empty() || is_windows_reserved_stem(&stem) {
        stem = format!("file_{stem}");
    }
    format!("{stem}{ext}")
}

fn downloads_dir() -> PathBuf {
    #[cfg(kiro_windows)]
    let base = std::env::var_os("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Downloads"))
        .unwrap_or_else(|| PathBuf::from("."));
    #[cfg(not(kiro_windows))]
    let base = std::env::var_os("HOME")
        .map(|p| PathBuf::from(p).join("Downloads"))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("Kiro Drop");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn unique_dest_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match filename.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (filename, String::new()),
    };
    for i in 1..1000u32 {
        let p = dir.join(format!("{stem} ({i}){ext}"));
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("{stem}_{}{ext}", crate::utils::get_now_ms()))
}

fn detect_lan_ip() -> Ipv4Addr {
    // Route-lookup trick: sends zero packets, just asks the OS which local IPv4
    // interface would reach the internet. Skip non-RFC1918 addresses (e.g. VPN/WARP/Tailscale CGNAT).
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("1.1.1.1:80").is_ok() {
            if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                if addr.ip().is_private() && !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
                    return *addr.ip();
                }
            }
        }
    }
    // Fallback: try RFC1918 router probes (works on offline LAN, Windows Mobile Hotspot, Android/iOS hotspot).
    for probe in [
        "192.168.1.1:80",
        "192.168.0.1:80",
        "192.168.137.1:80",
        "192.168.43.1:80",
        "10.0.0.1:80",
        "172.20.10.1:80",
    ] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                    if addr.ip().is_private() && !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
                        return *addr.ip();
                    }
                }
            }
        }
    }
    Ipv4Addr::LOCALHOST
}

pub fn guess_mime_type(name: &str) -> &'static str {
    let ext = match name.rsplit_once('.') {
        Some((_, e)) => e.to_ascii_lowercase(),
        None => return "application/octet-stream",
    };
    match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "heic" => "image/heic",
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "zip" => "application/zip",
        "7z" => "application/x-7z-compressed",
        "rar" => "application/vnd.rar",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "apk" => "application/vnd.android.package-archive",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

fn rfc5987_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for &b in input.as_bytes() {
        let is_attr_char = b.is_ascii_alphanumeric()
            || matches!(
                b,
                b'!' | b'#' | b'$' | b'&' | b'+' | b'-' | b'.' | b'^' | b'_' | b'`' | b'|' | b'~'
            );
        if is_attr_char {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn format_content_disposition(raw_name: &str) -> String {
    let safe = sanitize_upload_filename(raw_name);
    let ascii_raw: String = safe
        .chars()
        .map(|c| {
            if c.is_ascii() && !c.is_ascii_control() && !matches!(c, '"' | '\\' | ';') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let ascii_trimmed = ascii_raw.trim().trim_matches('.');
    let ascii = if ascii_trimmed.is_empty() {
        "file"
    } else {
        ascii_trimmed
    };
    let encoded = rfc5987_encode(&safe);
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}")
}

pub fn parse_single_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header_val.trim().strip_prefix("bytes=")?.trim();
    if spec.contains(',') {
        return None;
    }
    let (start_s, end_s) = spec.split_once('-')?;
    let start_s = start_s.trim();
    let end_s = end_s.trim();
    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_s.is_empty() {
        total_len - 1
    } else {
        let parsed: u64 = end_s.parse().ok()?;
        if parsed < start {
            return None;
        }
        parsed.min(total_len - 1)
    };
    Some((start, end))
}

fn read_blocking(stream: &mut TcpStream, buf: &mut [u8]) -> std::io::Result<usize> {
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        match stream.read(buf) {
            Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    return Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "read timeout"));
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            other => return other,
        }
    }
}

fn write_all_blocking(stream: &mut TcpStream, mut data: &[u8]) -> std::io::Result<()> {
    let deadline = Instant::now() + Duration::from_secs(60);
    while !data.is_empty() {
        match stream.write(data) {
            Ok(0) => {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::WriteZero,
                    "failed to write whole buffer",
                ));
            }
            Ok(n) => data = &data[n..],
            Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    return Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "write timeout"));
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

fn issue_download_ticket(tickets: &DownloadTicketMap, file_id: &str, peer_ip: IpAddr) -> Option<String> {
    let now = Instant::now();
    let mut guard = tickets.lock().ok()?;
    guard.retain(|_, (_, _, exp)| *exp > now);
    for (ticket, (fid, ip, exp)) in guard.iter() {
        if fid == file_id && *ip == peer_ip && exp.saturating_duration_since(now) > Duration::from_secs(60) {
            return Some(ticket.clone());
        }
    }
    let ticket = hex_encode(&random_bytes::<16>().ok()?);
    if guard.len() >= 64 {
        if let Some(oldest_key) = guard
            .iter()
            .min_by_key(|(_, (_, _, exp))| *exp)
            .map(|(k, _)| k.clone())
        {
            guard.remove(&oldest_key);
        }
    }
    guard.insert(
        ticket.clone(),
        (file_id.to_string(), peer_ip, now + LAN_DL_TICKET_TTL),
    );
    Some(ticket)
}

fn verify_download_ticket(
    tickets: &DownloadTicketMap,
    provided_ticket: &str,
    file_id: &str,
    peer_ip: IpAddr,
) -> bool {
    if provided_ticket.is_empty() {
        return false;
    }
    let now = Instant::now();
    let Ok(mut guard) = tickets.lock() else { return false };
    guard.retain(|_, (_, _, exp)| *exp > now);
    let mut matched = false;
    for (stored_ticket, (stored_fid, stored_ip, exp)) in guard.iter() {
        if constant_time_eq(provided_ticket, stored_ticket)
            && stored_fid == file_id
            && *stored_ip == peer_ip
            && now < *exp
        {
            matched = true;
        }
    }
    matched
}

pub fn render_qr_svg(content: &str) -> Result<String, String> {
    let code = QrCode::new(content.as_bytes()).map_err(|e| format!("qr_error: {e}"))?;
    let rendered = code
        .render::<svg::Color<'_>>()
        .min_dimensions(180, 180)
        .quiet_zone(true)
        .dark_color(svg::Color("#0b0f17"))
        .light_color(svg::Color("#ffffff"))
        .build();
    Ok(rendered)
}

fn aes_encrypt(key: &[u8; 32], iv: &[u8; 12], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "aes_init_failed".to_string())?;
    cipher
        .encrypt(Nonce::from_slice(iv), plaintext)
        .map_err(|_| "aes_encrypt_failed".to_string())
}

fn aes_decrypt(key: &[u8; 32], iv: &[u8; 12], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "aes_init_failed".to_string())?;
    cipher
        .decrypt(Nonce::from_slice(iv), ciphertext)
        .map_err(|_| "aes_decrypt_failed".to_string())
}

fn meta_iv_from(iv: &[u8; 12]) -> [u8; 12] {
    let mut out = *iv;
    out[0] ^= 0xff;
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_query(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = match pair.split_once('=') {
            Some((k, v)) => (k, v),
            None => (pair, ""),
        };
        map.insert(percent_decode(k), percent_decode(v));
    }
    map
}

fn push_recent(list: &Arc<Mutex<Vec<DropReceivedItem>>>, item: DropReceivedItem) {
    if let Ok(mut guard) = list.lock() {
        guard.insert(0, item);
        if guard.len() > 20 {
            guard.truncate(20);
        }
    }
}

fn lan_info_from(session: &LanSession) -> LanSessionInfo {
    let url = session.url.lock().map(|g| g.clone()).unwrap_or_default();
    let qr_svg = session.qr_svg.lock().map(|g| g.clone()).unwrap_or_default();
    let qr_consumed = session
        .pair_key
        .lock()
        .map(|g| g.is_none())
        .unwrap_or(false);
    let (paired_device, remote_approved, pending_approval) = session
        .pairing
        .lock()
        .map(|mut p| {
            expire_lan_pending(&mut p);
            let pending = if p.status == ApprovalStatus::Pending {
                Some(PendingApprovalInfo {
                    mode: "lan".to_string(),
                    device: p.device.clone().unwrap_or_else(|| "Phone".to_string()),
                    peer: p.bound_ip.map(|ip| ip.to_string()).unwrap_or_default(),
                    code: p.code.clone().unwrap_or_default(),
                    requested_at_ms: p.requested_at_ms,
                })
            } else {
                None
            };
            (
                p.device.clone(),
                p.status == ApprovalStatus::Approved,
                pending,
            )
        })
        .unwrap_or((None, false, None));
    LanSessionInfo {
        active: true,
        url,
        lan_ip: session.lan_ip.clone(),
        port: session.port,
        qr_svg,
        qr_consumed,
        phone_connected: session.phone_connected.load(Ordering::Relaxed),
        paired_device,
        remote_approved,
        pending_approval,
        shared_files: session
            .shared_files
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default(),
        recent: session.recent.lock().map(|g| g.clone()).unwrap_or_default(),
    }
}

fn cloud_info_from(session: &CloudSession) -> CloudSessionInfo {
    let (paired_device, remote_approved, pending_approval) = session
        .pairing
        .lock()
        .map(|mut p| {
            expire_cloud_pending(&mut p);
            let pending = if p.status == ApprovalStatus::Pending {
                Some(PendingApprovalInfo {
                    mode: "cloud".to_string(),
                    device: p.device.clone().unwrap_or_else(|| "Phone".to_string()),
                    peer: "E2EE Cloud".to_string(),
                    code: p.code.clone().unwrap_or_default(),
                    requested_at_ms: p.requested_at_ms,
                })
            } else {
                None
            };
            (
                p.device.clone(),
                p.status == ApprovalStatus::Approved,
                pending,
            )
        })
        .unwrap_or((None, false, None));
    CloudSessionInfo {
        active: true,
        room_id: session.room_id.clone(),
        share_url: session.share_url.clone(),
        qr_svg: session.qr_svg.clone(),
        expires_at: session.expires_at,
        live_clipboard: CLOUD_LIVE_CLIPBOARD.load(Ordering::Relaxed),
        paired_device,
        remote_approved,
        pending_approval,
        recent: session.recent.lock().map(|g| g.clone()).unwrap_or_default(),
    }
}

// ---------------------------------------------------------------------------
// Kiro Remote Helpers (Strictly Allowlisted — ZERO Power Actions)
// ---------------------------------------------------------------------------

fn expire_lan_pending(p: &mut LanPairingState) {
    if p.status == ApprovalStatus::Pending {
        if let Some(at) = p.requested_at {
            if at.elapsed() > APPROVAL_TTL {
                p.status = ApprovalStatus::Rejected;
                p.session_token = None;
                p.bound_ip = None;
                p.code = None;
                p.requested_at = None;
            }
        }
    }
}

fn expire_cloud_pending(p: &mut CloudPairingState) {
    if p.status == ApprovalStatus::Pending {
        if let Some(at) = p.requested_at {
            if at.elapsed() > APPROVAL_TTL {
                p.status = ApprovalStatus::Rejected;
                p.code = None;
                p.requested_at = None;
            }
        }
    }
}

fn sanitize_device_label(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control() && *c != '<' && *c != '>')
        .take(48)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Phone".to_string()
    } else {
        trimmed.to_string()
    }
}

fn generate_pair_code() -> Result<String, String> {
    let bytes = random_bytes::<2>()?;
    let val = (u16::from_be_bytes(bytes) % 9000) + 1000;
    Ok(format!("{val:04}"))
}

fn consume_pair_key(slot: &mut Option<String>, provided: &str) -> Result<(), &'static str> {
    let Some(ref expected) = *slot else {
        return Err("pair_key_used");
    };
    if !constant_time_eq(provided, expected) {
        return Err("invalid_pair_key");
    }
    *slot = None;
    Ok(())
}

/// Strict allowlist for Kiro Remote actions.
/// Shutdown, restart, sleep, lock, hibernate, logoff, quit, and shell exec are
/// intentionally excluded and always rejected.
pub fn parse_remote_action(action: &str) -> Result<&'static str, &'static str> {
    match action.trim() {
        "media_play_pause" => Ok("media_play_pause"),
        "media_next" => Ok("media_next"),
        "media_prev" => Ok("media_prev"),
        "vol_up" => Ok("vol_up"),
        "vol_down" => Ok("vol_down"),
        "vol_set" => Ok("vol_set"),
        "vol_mute" => Ok("vol_mute"),
        "bright_up" => Ok("bright_up"),
        "bright_down" => Ok("bright_down"),
        "bright_set" => Ok("bright_set"),
        "slide_prev" => Ok("slide_prev"),
        "slide_next" => Ok("slide_next"),
        "slide_space" => Ok("slide_space"),
        "slide_esc" => Ok("slide_esc"),
        "keep_awake_toggle" => Ok("keep_awake_toggle"),
        _ => Err("action_not_allowed"),
    }
}

fn build_remote_status_json() -> serde_json::Value {
    let media = crate::commands::get_media_info();
    let media_json = match media {
        Some(m) => serde_json::json!({
            "hasMedia": m.has_media,
            "isPlaying": m.is_playing,
            "title": m.title,
            "artist": m.artist,
        }),
        None => serde_json::json!({
            "hasMedia": false,
            "isPlaying": false,
            "title": "",
            "artist": "",
        }),
    };
    let volume = crate::state::CURRENT_VOLUME.load(Ordering::Relaxed).min(100);
    let muted = crate::state::CURRENT_MUTED.load(Ordering::Relaxed);
    let brightness = crate::state::CURRENT_BRIGHTNESS.load(Ordering::Relaxed).min(100);
    let keep_awake = crate::commands::get_keep_awake();
    serde_json::json!({
        "media": media_json,
        "volume": volume,
        "muted": muted,
        "brightness": brightness,
        "keepAwake": keep_awake,
    })
}

fn execute_remote_action(
    app: &AppHandle,
    action: &str,
    value: Option<f64>,
) -> Result<serde_json::Value, &'static str> {
    let cmd = parse_remote_action(action)?;
    match cmd {
        "media_play_pause" => {
            crate::commands::media_play_pause();
        }
        "media_next" => {
            crate::commands::media_next();
        }
        "media_prev" => {
            crate::commands::media_previous();
        }
        "vol_up" => {
            if let Some(tx) = crate::state::COMMAND_SENDER.get() {
                let _ = tx.send(crate::types::SystemCommand::VolumeUp);
            }
        }
        "vol_down" => {
            if let Some(tx) = crate::state::COMMAND_SENDER.get() {
                let _ = tx.send(crate::types::SystemCommand::VolumeDown);
            }
        }
        "vol_set" => {
            let pct = value.filter(|v| v.is_finite()).unwrap_or(50.0).clamp(0.0, 100.0);
            crate::commands::set_volume((pct / 100.0) as f32);
            crate::state::CURRENT_VOLUME.store(pct.round() as u32, Ordering::Relaxed);
            if pct > 0.0 {
                crate::state::CURRENT_MUTED.store(false, Ordering::Relaxed);
            }
        }
        "vol_mute" => {
            if let Some(tx) = crate::state::COMMAND_SENDER.get() {
                let _ = tx.send(crate::types::SystemCommand::VolumeMute);
            }
            let prev = crate::state::CURRENT_MUTED.load(Ordering::Relaxed);
            crate::state::CURRENT_MUTED.store(!prev, Ordering::Relaxed);
        }
        "bright_up" => {
            let cur = crate::state::CURRENT_BRIGHTNESS.load(Ordering::Relaxed);
            crate::commands::set_brightness(app.clone(), (cur + 10).min(100));
        }
        "bright_down" => {
            let cur = crate::state::CURRENT_BRIGHTNESS.load(Ordering::Relaxed);
            crate::commands::set_brightness(app.clone(), cur.saturating_sub(10));
        }
        "bright_set" => {
            let pct = value.filter(|v| v.is_finite()).unwrap_or(50.0).clamp(0.0, 100.0).round() as u32;
            crate::commands::set_brightness(app.clone(), pct);
        }
        "slide_prev" => {
            let _ = crate::commands::remote_send_safe_key("left");
        }
        "slide_next" => {
            let _ = crate::commands::remote_send_safe_key("right");
        }
        "slide_space" => {
            let _ = crate::commands::remote_send_safe_key("space");
        }
        "slide_esc" => {
            let _ = crate::commands::remote_send_safe_key("esc");
        }
        "keep_awake_toggle" => {
            let next = !crate::commands::get_keep_awake();
            crate::commands::set_keep_awake(next);
        }
        _ => return Err("action_not_allowed"),
    }
    Ok(build_remote_status_json())
}

pub fn is_same_origin_allowed(origin: &str, host: &str) -> bool {
    let trimmed = origin.trim();
    if trimmed.is_empty() {
        return true;
    }
    let host = host.trim();
    if host.is_empty() {
        return false;
    }
    let expected = format!("http://{host}");
    trimmed.eq_ignore_ascii_case(&expected)
}

fn write_http_html_csp(stream: &mut TcpStream, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = write_all_blocking(stream, header.as_bytes());
    let _ = write_all_blocking(stream, body);
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = write_all_blocking(stream, header.as_bytes());
    let _ = write_all_blocking(stream, body);
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn write_http_no_content(stream: &mut TcpStream) {
    let header = b"HTTP/1.1 204 No Content\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
    let _ = write_all_blocking(stream, header);
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn write_http_json(stream: &mut TcpStream, status: &str, val: &serde_json::Value) {
    let bytes = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    write_http_response(stream, status, "application/json; charset=utf-8", &bytes);
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

// ---------------------------------------------------------------------------
// Embedded Mobile LAN Web UI
// ---------------------------------------------------------------------------

const LAN_WEB_HTML: &str = r#"<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<meta name="referrer" content="no-referrer" />
<title>Kiro Drop &amp; Remote · Wi-Fi</title>
<style>
  :root {
    --bg: #07090f; --card: rgba(20, 24, 34, 0.88); --line: rgba(255,255,255,0.1);
    --text: #f8fafc; --muted: rgba(226,232,240,0.62); --accent: #38bdf8; --ok: #34d399; --err: #f87171;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0; min-height: 100dvh; color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
    background: radial-gradient(600px 340px at 50% -10%, rgba(56,189,248,0.18), transparent 65%), var(--bg);
    padding: 16px 14px 36px;
  }
  .wrap { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 14px; border-radius: 18px; background: var(--card); border: 1px solid var(--line);
  }
  .brand strong { font-size: 16px; display: block; }
  .brand span { font-size: 11px; color: var(--muted); }
  .badge { font-size: 11px; font-weight: 600; color: var(--accent); background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.3); padding: 5px 9px; border-radius: 999px; white-space: nowrap; }
  .tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 14px; background: var(--card); border: 1px solid var(--line); }
  .tab-btn {
    border: 0; border-radius: 10px; background: transparent; color: var(--muted);
    padding: 9px 10px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .tab-btn.active { background: rgba(56,189,248,0.2); color: #e0f2fe; border: 1px solid rgba(56,189,248,0.35); }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  h2 { margin: 0; font-size: 13px; font-weight: 700; display: flex; align-items: center; justify-content: space-between; }
  .upload {
    width: 100%; padding: 15px; border-radius: 13px; text-align: center; cursor: pointer;
    border: 1.5px dashed rgba(56,189,248,0.48); background: rgba(56,189,248,0.08);
    color: #e0f2fe; font-weight: 600; font-size: 13.5px; display: block;
  }
  input[type=file] { display: none; }
  textarea {
    width: 100%; min-height: 66px; resize: vertical; background: rgba(0,0,0,0.35); color: var(--text);
    border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; font: inherit; font-size: 13.5px; outline: none;
  }
  button, a.dl {
    border: 1px solid var(--line); border-radius: 11px; background: rgba(255,255,255,0.08);
    color: var(--text); padding: 9px 13px; font: inherit; font-size: 12.5px; font-weight: 600;
    cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center;
  }
  button:active { transform: scale(0.97); }
  .primary { background: linear-gradient(135deg, #0ea5e9, #2563eb); border-color: transparent; color: #fff; width: 100%; }
  .list { display: flex; flex-direction: column; gap: 7px; }
  .item {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 11px; border-radius: 12px; background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.07);
  }
  .info { min-width: 0; flex: 1; }
  .title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .txt { font-size: 12.5px; white-space: pre-wrap; word-break: break-word; max-height: 88px; overflow: auto; }
  .status { font-size: 12px; padding: 9px 12px; border-radius: 11px; background: rgba(255,255,255,0.05); border: 1px solid var(--line); display: none; }
  .status.ok { display: block; color: var(--ok); border-color: rgba(52,211,153,0.3); }
  .status.err { display: block; color: var(--err); border-color: rgba(248,113,113,0.35); }
  .prog { height: 4px; border-radius: 99px; background: rgba(255,255,255,0.08); overflow: hidden; display: none; }
  .prog > div { height: 100%; width: 0%; background: #38bdf8; transition: width .12s linear; }
  .empty { font-size: 12px; color: var(--muted); text-align: center; padding: 6px 0; }
  .gate { text-align: center; padding: 24px 16px; gap: 12px; }
  .gate-code { font-size: 36px; font-weight: 800; letter-spacing: 0.22em; color: var(--accent); padding: 10px 16px; border-radius: 14px; background: rgba(56,189,248,0.1); border: 1px solid rgba(56,189,248,0.32); display: inline-block; margin: 4px auto; }
  .media-meta { display: flex; flex-direction: column; gap: 2px; }
  .media-title { font-size: 14.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .media-artist { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .media-btns { display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 8px; }
  .media-btns button { height: 48px; font-size: 18px; border-radius: 14px; }
  .media-btns .play-btn { background: linear-gradient(135deg, #0ea5e9, #2563eb); border-color: transparent; color: #fff; }
  .slider-row { display: grid; grid-template-columns: 38px 1fr 38px; gap: 8px; align-items: center; }
  .slider-row button { height: 38px; padding: 0; font-size: 16px; }
  input[type=range] { width: 100%; accent-color: #38bdf8; height: 28px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .grid-2 button { height: 44px; font-size: 13px; }
  .toggle-btn { width: 100%; height: 42px; justify-content: space-between; padding: 0 14px; }
  .toggle-btn.on { background: rgba(52,211,153,0.15); border-color: rgba(52,211,153,0.4); color: #a7f3d0; }
  .sec-note { font-size: 11px; color: var(--muted); text-align: center; line-height: 1.4; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="brand"><strong>Kiro</strong><span id="subHead">Yerel Wi-Fi · Güvenli Bağlantı</span></div>
    <span class="badge" id="badgeText">Wi-Fi · Ücretsiz</span>
  </div>

  <div id="status" class="status"></div>

  <section id="gateCard" class="card gate">
    <h2 id="gateTitle" style="justify-content:center">Bilgisayarda Onay Bekleniyor</h2>
    <div id="gateCode" class="gate-code hidden">----</div>
    <div id="gateDesc" class="sub">Güvenlik için ilk bağlantıda bilgisayar ekranındaki Kiro penceresinden bu kodu onaylayın.</div>
  </section>

  <div id="appBody" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
    <div class="tabs" role="tablist">
      <button id="tabDrop" class="tab-btn active" type="button">Aktarım</button>
      <button id="tabRemote" class="tab-btn" type="button">Kumanda</button>
    </div>

    <div id="paneDrop" style="display:flex;flex-direction:column;gap:12px;">
      <section class="card">
        <h2 id="upTitle">Bilgisayara Gönder</h2>
        <label class="upload" for="fileIn" id="upLabel">Fotoğraf veya Dosya Seç</label>
        <input id="fileIn" type="file" multiple />
        <div class="prog" id="progWrap"><div id="progBar"></div></div>
      </section>
      <section class="card">
        <h2 id="txtTitle">Hızlı Metin / Link</h2>
        <textarea id="txtIn" placeholder="Metin veya link yapıştır..."></textarea>
        <button class="primary" id="txtBtn" type="button">Bilgisayara Gönder</button>
        <div class="list" id="txtList"></div>
      </section>
      <section class="card">
        <h2 id="dlTitle">Bilgisayardan Gelenler</h2>
        <div class="list" id="fileList"></div>
      </section>
    </div>

    <div id="paneRemote" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
      <section class="card">
        <h2 id="mediaHead">Medya</h2>
        <div class="media-meta">
          <div id="mediaTitle" class="media-title">—</div>
          <div id="mediaArtist" class="media-artist"></div>
        </div>
        <div class="media-btns">
          <button type="button" id="btnPrev" aria-label="Previous">⏮</button>
          <button type="button" id="btnPlay" class="play-btn" aria-label="Play/Pause">⏯</button>
          <button type="button" id="btnNext" aria-label="Next">⏭</button>
        </div>
      </section>

      <section class="card">
        <h2><span id="volHead">Ses</span><span id="volVal" class="sub">50%</span></h2>
        <div class="slider-row">
          <button type="button" id="btnVolDown">−</button>
          <input id="volRange" type="range" min="0" max="100" value="50" />
          <button type="button" id="btnVolUp">+</button>
        </div>
        <button type="button" id="btnMute">Sesi Kapat / Aç</button>
      </section>

      <section class="card">
        <h2><span id="brHead">Parlaklık</span><span id="brVal" class="sub">50%</span></h2>
        <div class="slider-row">
          <button type="button" id="btnBrDown">−</button>
          <input id="brRange" type="range" min="0" max="100" value="50" />
          <button type="button" id="btnBrUp">+</button>
        </div>
      </section>

      <section class="card">
        <h2 id="slideHead">Sunum &amp; Video</h2>
        <div class="grid-2">
          <button type="button" id="btnSlidePrev">← Önceki</button>
          <button type="button" id="btnSlideNext">Sonraki →</button>
          <button type="button" id="btnSlideSpace">⏯ Space</button>
          <button type="button" id="btnSlideEsc">Esc Çık</button>
        </div>
      </section>

      <section class="card">
        <button type="button" id="btnAwake" class="toggle-btn">
          <span id="awakeLabel">Uyanık Tut</span>
          <span id="awakeState">Kapalı</span>
        </button>
        <div id="secNote" class="sec-note">Güvenlik nedeniyle kapatma, yeniden başlatma veya uyku komutları kumandada yer almaz.</div>
      </section>
    </div>
  </div>
</div>
<script>
(() => {
  const isTr = (navigator.language || "en").toLowerCase().startsWith("tr");
  const T = isTr ? {
    sub: "Yerel Wi-Fi · Tek kullanımlık QR", badge: "Wi-Fi · Ücretsiz",
    tabDrop: "Aktarım", tabRemote: "Kumanda",
    waitTitle: "Bilgisayarda Onay Bekleniyor",
    waitDesc: "İlk bağlantıda güvenliğiniz için bilgisayar ekranındaki Kiro çentiğinden bu kodu onaylayın.",
    usedTitle: "QR Kod Kullanıldı",
    usedDesc: "Bu QR kod tek kullanımlıktır. Bilgisayarda 'Yeni QR' oluşturup tekrar okutun.",
    rejTitle: "Bağlantı Reddedildi",
    rejDesc: "İstek reddedildi veya süresi doldu. Bilgisayardan yeni QR oluşturun.",
    upTitle: "Bilgisayara Gönder", upLabel: "Fotoğraf veya Dosya Seç",
    txtTitle: "Hızlı Metin / Link", txtPh: "Metin veya link yapıştır...", txtBtn: "Bilgisayara Gönder",
    dlTitle: "Bilgisayardan Gelenler", dl: "İndir", copy: "Kopyala", copied: "Kopyalandı",
    noFiles: "Bilgisayarda henüz dosya paylaşılmadı.", noTexts: "Henüz metin paylaşılmadı.",
    sentFile: "Bilgisayara kaydedildi: Downloads/Kiro Drop", sentTxt: "Metin bilgisayara gönderildi.",
    err: "İşlem başarısız.",
    mediaHead: "Medya", noMedia: "Aktif medya yok", volHead: "Ses", muteOn: "Sesi Aç", muteOff: "Sesi Kapat",
    brHead: "Parlaklık", slideHead: "Sunum & Video", sPrev: "← Önceki", sNext: "Sonraki →", sSpace: "⏯ Space", sEsc: "Esc Çık",
    awake: "Uyanık Tut", on: "Açık", off: "Kapalı",
    secNote: "Güvenlik nedeniyle kapatma, yeniden başlatma veya uyku komutları kumandada yer almaz."
  } : {
    sub: "Local Wi-Fi · One-time QR", badge: "Wi-Fi · Free",
    tabDrop: "Drop", tabRemote: "Remote",
    waitTitle: "Waiting for PC Approval",
    waitDesc: "For your security, approve this code from the Kiro notch on your PC for first-time pairing.",
    usedTitle: "QR Code Already Used",
    usedDesc: "This QR key is single-use. Generate a 'New QR' on your PC and scan again.",
    rejTitle: "Connection Rejected",
    rejDesc: "The request was rejected or expired. Generate a new QR on your PC.",
    upTitle: "Send to PC", upLabel: "Pick Photos or Files",
    txtTitle: "Quick Text / Link", txtPh: "Paste text or link...", txtBtn: "Send to PC",
    dlTitle: "From PC", dl: "Download", copy: "Copy", copied: "Copied",
    noFiles: "No files shared from PC yet.", noTexts: "No text shared yet.",
    sentFile: "Saved to PC: Downloads/Kiro Drop", sentTxt: "Sent to PC.",
    err: "Action failed.",
    mediaHead: "Media", noMedia: "No active media", volHead: "Volume", muteOn: "Unmute", muteOff: "Mute",
    brHead: "Brightness", slideHead: "Slides & Video", sPrev: "← Prev", sNext: "Next →", sSpace: "⏯ Space", sEsc: "Esc Exit",
    awake: "Keep Awake", on: "On", off: "Off",
    secNote: "For safety, shutdown, restart, and sleep commands are never exposed."
  };
  const $ = (id) => document.getElementById(id);
  $("subHead").textContent = T.sub; $("badgeText").textContent = T.badge;
  $("tabDrop").textContent = T.tabDrop; $("tabRemote").textContent = T.tabRemote;
  $("upTitle").textContent = T.upTitle; $("upLabel").textContent = T.upLabel;
  $("txtTitle").textContent = T.txtTitle; $("txtIn").placeholder = T.txtPh; $("txtBtn").textContent = T.txtBtn;
  $("dlTitle").textContent = T.dlTitle;
  $("mediaHead").textContent = T.mediaHead; $("volHead").textContent = T.volHead; $("brHead").textContent = T.brHead;
  $("slideHead").textContent = T.slideHead; $("btnSlidePrev").textContent = T.sPrev; $("btnSlideNext").textContent = T.sNext;
  $("btnSlideSpace").textContent = T.sSpace; $("btnSlideEsc").textContent = T.sEsc;
  $("awakeLabel").textContent = T.awake; $("secNote").textContent = T.secNote;

  const storeKey = "kiro_lan_" + (location.port || "80");
  const hashP = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  const queryP = new URLSearchParams(location.search);
  const pairKey = hashP.get("p") || queryP.get("p") || hashP.get("t") || queryP.get("t") || "";
  try {
    if (pairKey) history.replaceState(null, "", location.pathname);
  } catch {}

  let token = "";
  let pairCode = "";
  let approved = false;
  let activeTab = "drop";
  let pollTimer = null;
  let draggingVol = false;
  let draggingBr = false;
  let volTimer = null;
  let brTimer = null;

  function deviceLabel() {
    const ua = navigator.userAgent || "";
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua)) return "iPad";
    if (/Android/i.test(ua)) return "Android";
    return isTr ? "Telefon" : "Phone";
  }

  function setStatus(msg, ok) {
    const s = $("status"); s.textContent = msg; s.className = "status " + (ok ? "ok" : "err");
  }
  function fmt(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
  function showGate(title, desc, code) {
    $("gateCard").classList.remove("hidden");
    $("appBody").classList.add("hidden");
    $("gateTitle").textContent = title;
    $("gateDesc").textContent = desc;
    if (code) {
      $("gateCode").textContent = code;
      $("gateCode").classList.remove("hidden");
    } else {
      $("gateCode").classList.add("hidden");
    }
  }
  function showApp() {
    $("gateCard").classList.add("hidden");
    $("appBody").classList.remove("hidden");
  }
  function switchTab(tab) {
    activeTab = tab;
    $("tabDrop").classList.toggle("active", tab === "drop");
    $("tabRemote").classList.toggle("active", tab === "remote");
    $("paneDrop").classList.toggle("hidden", tab !== "drop");
    $("paneRemote").classList.toggle("hidden", tab !== "remote");
    schedulePoll();
  }
  $("tabDrop").onclick = () => switchTab("drop");
  $("tabRemote").onclick = () => switchTab("remote");

  function applyRemoteState(r) {
    if (!r) return;
    const m = r.media || {};
    $("mediaTitle").textContent = m.hasMedia && m.title ? m.title : T.noMedia;
    $("mediaArtist").textContent = m.hasMedia && m.artist ? m.artist : "";
    $("btnPlay").textContent = m.isPlaying ? "⏸" : "▶";
    if (!draggingVol && typeof r.volume === "number") {
      $("volRange").value = String(r.volume);
      $("volVal").textContent = r.volume + "%";
    }
    $("btnMute").textContent = r.muted ? T.muteOn : T.muteOff;
    if (!draggingBr && typeof r.brightness === "number") {
      $("brRange").value = String(r.brightness);
      $("brVal").textContent = r.brightness + "%";
    }
    const awake = !!r.keepAwake;
    $("btnAwake").classList.toggle("on", awake);
    $("awakeState").textContent = awake ? T.on : T.off;
  }

  async function sendRemote(action, value) {
    if (!approved || !token) return;
    try {
      const body = value === undefined ? { action } : { action, value };
      const res = await fetch("/api/remote", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Drop-Token": token },
        body: JSON.stringify(body)
      });
      if (res.status === 403) { approved = false; showGate(T.rejTitle, T.rejDesc, ""); return; }
      if (!res.ok) { setStatus(T.err, false); return; }
      const data = await res.json();
      if (data && data.remote) applyRemoteState(data.remote);
    } catch { setStatus(T.err, false); }
  }

  $("btnPrev").onclick = () => sendRemote("media_prev");
  $("btnPlay").onclick = () => sendRemote("media_play_pause");
  $("btnNext").onclick = () => sendRemote("media_next");
  $("btnVolDown").onclick = () => sendRemote("vol_down");
  $("btnVolUp").onclick = () => sendRemote("vol_up");
  $("btnMute").onclick = () => sendRemote("vol_mute");
  $("btnBrDown").onclick = () => sendRemote("bright_down");
  $("btnBrUp").onclick = () => sendRemote("bright_up");
  $("btnSlidePrev").onclick = () => sendRemote("slide_prev");
  $("btnSlideNext").onclick = () => sendRemote("slide_next");
  $("btnSlideSpace").onclick = () => sendRemote("slide_space");
  $("btnSlideEsc").onclick = () => sendRemote("slide_esc");
  $("btnAwake").onclick = () => sendRemote("keep_awake_toggle");

  $("volRange").onpointerdown = () => { draggingVol = true; };
  $("volRange").onpointerup = () => { draggingVol = false; };
  $("volRange").oninput = (e) => {
    const v = Number(e.target.value);
    $("volVal").textContent = v + "%";
    clearTimeout(volTimer);
    volTimer = setTimeout(() => sendRemote("vol_set", v), 90);
  };
  $("volRange").onchange = (e) => { draggingVol = false; sendRemote("vol_set", Number(e.target.value)); };

  $("brRange").onpointerdown = () => { draggingBr = true; };
  $("brRange").onpointerup = () => { draggingBr = false; };
  $("brRange").oninput = (e) => {
    const v = Number(e.target.value);
    $("brVal").textContent = v + "%";
    clearTimeout(brTimer);
    brTimer = setTimeout(() => sendRemote("bright_set", v), 90);
  };
  $("brRange").onchange = (e) => { draggingBr = false; sendRemote("bright_set", Number(e.target.value)); };

  let lastFilesSigRef = { v: "" };
  let lastTextsSigRef = { v: "" };
  let refreshing = false;

  function uploadOne(file) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const wrap = $("progWrap"), bar = $("progBar");
      wrap.style.display = "block"; bar.style.width = "5%";
      xhr.open("POST", "/api/upload?name=" + encodeURIComponent(file.name));
      xhr.setRequestHeader("X-Drop-Token", token);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) bar.style.width = Math.max(5, Math.round(ev.loaded / ev.total * 100)) + "%";
      };
      xhr.onload = () => {
        wrap.style.display = "none"; bar.style.width = "0%";
        if (xhr.status >= 200 && xhr.status < 300) { setStatus(T.sentFile, true); refresh(); }
        else setStatus(T.err + " (HTTP " + xhr.status + ")", false);
        resolve();
      };
      xhr.onerror = () => { wrap.style.display = "none"; setStatus(T.err, false); resolve(); };
      xhr.send(file);
    });
  }
  $("fileIn").onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    for (const f of files) await uploadOne(f);
  };
  $("txtBtn").onclick = async () => {
    const text = $("txtIn").value.trim();
    if (!text) return;
    try {
      const res = await fetch("/api/text", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Drop-Token": token },
        body: JSON.stringify({ text })
      });
      if (res.ok) { $("txtIn").value = ""; setStatus(T.sentTxt, true); refresh(); }
      else setStatus(T.err + " (HTTP " + res.status + ")", false);
    } catch { setStatus(T.err, false); }
  };
  function buildDownloadHref(f) {
    const base = "/api/file/" + encodeURIComponent(f.id);
    if (f.dlTicket) return base + "?dl=" + encodeURIComponent(f.dlTicket);
    return base + "?t=" + encodeURIComponent(token);
  }
  async function refresh() {
    if (document.hidden || !token || refreshing) return;
    refreshing = true;
    try {
      if (!approved) {
        await pollPairStatus();
        return;
      }
      const res = await fetch("/api/state", { headers: { "X-Drop-Token": token } });
      if (res.status === 403) {
        approved = false;
        showGate(T.rejTitle, T.rejDesc, "");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (data.remote) applyRemoteState(data.remote);

      const filesArr = Array.isArray(data.files) ? data.files : [];
      const filesSig = JSON.stringify(filesArr.map((f) => [f.id, f.name, f.size, f.dlTicket || ""]));
      if (filesSig !== lastFilesSigRef.v) {
        lastFilesSigRef.v = filesSig;
        const fl = $("fileList"); fl.textContent = "";
        if (filesArr.length === 0) {
          const d = document.createElement("div"); d.className = "empty"; d.textContent = T.noFiles; fl.appendChild(d);
        } else {
          for (const f of filesArr) {
            const row = document.createElement("div"); row.className = "item";
            const info = document.createElement("div"); info.className = "info";
            const t = document.createElement("div"); t.className = "title"; t.textContent = f.name;
            const s = document.createElement("div"); s.className = "sub"; s.textContent = fmt(f.size || 0);
            info.appendChild(t); info.appendChild(s);
            const a = document.createElement("a");
            a.className = "dl";
            a.textContent = T.dl;
            a.href = buildDownloadHref(f);
            a.setAttribute("download", f.name || "file");
            row.appendChild(info); row.appendChild(a); fl.appendChild(row);
          }
        }
      }

      const textsArr = Array.isArray(data.texts) ? data.texts : [];
      const textsSig = JSON.stringify(textsArr.map((tx) => [tx.id, tx.text]));
      if (textsSig !== lastTextsSigRef.v) {
        lastTextsSigRef.v = textsSig;
        const tl = $("txtList"); tl.textContent = "";
        if (textsArr.length === 0) {
          const d = document.createElement("div"); d.className = "empty"; d.textContent = T.noTexts; tl.appendChild(d);
        } else {
          for (const tx of textsArr) {
            const row = document.createElement("div"); row.className = "item";
            const info = document.createElement("div"); info.className = "info";
            const body = document.createElement("div"); body.className = "txt"; body.textContent = tx.text;
            info.appendChild(body);
            const b = document.createElement("button"); b.type = "button"; b.textContent = T.copy;
            b.onclick = async () => { try { await navigator.clipboard.writeText(tx.text); } catch {} b.textContent = T.copied; setTimeout(() => b.textContent = T.copy, 1200); };
            row.appendChild(info); row.appendChild(b); tl.appendChild(row);
          }
        }
      }
    } catch {} finally {
      refreshing = false;
    }
  }

  async function pollPairStatus() {
    try {
      const res = await fetch("/api/pair-status", { headers: { "X-Drop-Token": token } });
      if (!res.ok) {
        sessionStorage.removeItem(storeKey);
        showGate(T.usedTitle, T.usedDesc, "");
        return;
      }
      const data = await res.json();
      if (data.status === "approved") {
        approved = true;
        showApp();
        await refresh();
        schedulePoll();
      } else if (data.status === "pending") {
        pairCode = data.code || pairCode;
        showGate(T.waitTitle, T.waitDesc, pairCode);
      } else {
        sessionStorage.removeItem(storeKey);
        showGate(T.rejTitle, T.rejDesc, "");
      }
    } catch {}
  }

  function schedulePoll() {
    if (pollTimer) clearInterval(pollTimer);
    const ms = !approved ? 1200 : activeTab === "remote" ? 1800 : 2500;
    pollTimer = setInterval(refresh, ms);
  }

  async function init() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storeKey) || "null");
      if (saved && saved.token && !pairKey) {
        token = saved.token;
        pairCode = saved.code || "";
        await pollPairStatus();
        schedulePoll();
        return;
      }
    } catch {}
    if (!pairKey) {
      showGate(T.usedTitle, T.usedDesc, "");
      return;
    }
    try {
      const res = await fetch("/api/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Pair-Key": pairKey },
        body: JSON.stringify({ device: deviceLabel() })
      });
      if (!res.ok) {
        showGate(T.usedTitle, T.usedDesc, "");
        return;
      }
      const data = await res.json();
      token = data.sessionToken;
      pairCode = data.code;
      sessionStorage.setItem(storeKey, JSON.stringify({ token, code: pairCode }));
      showGate(T.waitTitle, T.waitDesc, pairCode);
      schedulePoll();
    } catch {
      showGate(T.rejTitle, T.rejDesc, "");
    }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  init();
})();
</script>
</body>
</html>"#;

// ---------------------------------------------------------------------------
// LAN HTTP Server Handler
// ---------------------------------------------------------------------------

struct LanConnCtx {
    app: AppHandle,
    pair_key: Arc<Mutex<Option<String>>>,
    pairing: Arc<Mutex<LanPairingState>>,
    download_tickets: DownloadTicketMap,
    remote_limiter: Arc<Mutex<RemoteRateLimiter>>,
    phone_connected: Arc<AtomicBool>,
    last_activity: Arc<Mutex<Instant>>,
    shared_files: Arc<Mutex<Vec<DropSharedFile>>>,
    shared_texts: Arc<Mutex<Vec<(String, String, i64)>>>,
    recent: Arc<Mutex<Vec<DropReceivedItem>>>,
    auth_failures: Arc<Mutex<HashMap<IpAddr, (u32, Instant)>>>,
    uploaded_bytes: Arc<AtomicU64>,
    uploaded_files: Arc<AtomicUsize>,
}

fn handle_lan_client(mut stream: TcpStream, peer_ip: IpAddr, ctx: &LanConnCtx) {
    // CRITICAL (Windows/Winsock2): accept() inherits non-blocking mode (FIONBIO=1)
    // from the non-blocking TcpListener. Blocking timeouts are ignored while non-blocking,
    // which caused large downloads/uploads to abort with WouldBlock mid-transfer.
    if stream.set_nonblocking(false).is_err() {
        return;
    }
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    if is_auth_blocked(&ctx.auth_failures, peer_ip) {
        write_http_response(&mut stream, "429 Too Many Requests", "text/plain; charset=utf-8", b"Too many attempts");
        return;
    }

    let head_start = Instant::now();
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        if head_start.elapsed() >= LAN_HEAD_DEADLINE {
            write_http_response(&mut stream, "408 Request Timeout", "text/plain", b"Header timeout");
            return;
        }
        match read_blocking(&mut stream, &mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
        if let Some(pos) = find_header_end(&buf) {
            break pos;
        }
        if buf.len() > LAN_MAX_HEAD {
            write_http_response(&mut stream, "431 Request Header Fields Too Large", "text/plain", b"Header too large");
            return;
        }
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));

    let body_start = head_end + 4;
    let head_str = String::from_utf8_lossy(&buf[..head_end]).into_owned();
    let mut lines = head_str.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");

    let (path, query_str) = match target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (target, ""),
    };
    let query = parse_query(query_str);

    // Ignore harmless browser probes before auth so they never trip the 429 lockout.
    if (method == "GET" || method == "HEAD")
        && matches!(
            path,
            "/favicon.ico"
                | "/apple-touch-icon.png"
                | "/apple-touch-icon-precomposed.png"
                | "/robots.txt"
        )
    {
        write_http_no_content(&mut stream);
        return;
    }

    // Serve the static shell without requiring the token so `#p=<pair_key>` never
    // leaves the browser in plaintext HTTP request lines. All /api/* routes
    // strictly require pairing + PC approval.
    if method == "GET" && path == "/" {
        write_http_html_csp(&mut stream, LAN_WEB_HTML.as_bytes());
        return;
    }

    let mut header_token = String::new();
    let mut header_pair_key = String::new();
    let mut header_host = String::new();
    let mut header_origin = String::new();
    let mut header_range = String::new();
    let mut header_expect = String::new();
    let mut content_length: u64 = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            match k.trim().to_ascii_lowercase().as_str() {
                "x-drop-token" => header_token = v.trim().to_string(),
                "x-pair-key" => header_pair_key = v.trim().to_string(),
                "host" => header_host = v.trim().to_string(),
                "origin" => header_origin = v.trim().to_string(),
                "range" => header_range = v.trim().to_string(),
                "expect" => header_expect = v.trim().to_string(),
                "content-length" => content_length = v.trim().parse().unwrap_or(0),
                _ => {}
            }
        }
    }

    if path.starts_with("/api/") && !is_same_origin_allowed(&header_origin, &header_host) {
        write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", b"Cross-origin blocked");
        return;
    }

    // Single-use QR pairing endpoint: consumes pair_key permanently and enters
    // PendingApproval until the user explicitly approves on the PC.
    if method == "POST" && path == "/api/pair" {
        if content_length > PAIR_MAX_BODY_BYTES {
            write_http_json(&mut stream, "413 Payload Too Large", &serde_json::json!({ "error": "invalid_size" }));
            return;
        }
        let provided_key = if !header_pair_key.is_empty() {
            header_pair_key.as_str()
        } else {
            query.get("p").map(String::as_str).unwrap_or("")
        };
        let mut device = "Phone".to_string();
        if content_length > 0 {
            let mut body = buf[body_start..].to_vec();
            while (body.len() as u64) < content_length {
                let need = (content_length as usize - body.len()).min(chunk.len());
                match read_blocking(&mut stream, &mut chunk[..need]) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => body.extend_from_slice(&chunk[..n]),
                }
            }
            body.truncate(content_length as usize);
            if let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&body) {
                if let Some(d) = parsed.get("device").and_then(|v| v.as_str()) {
                    device = sanitize_device_label(d);
                }
            }
        }
        let consume_res = ctx
            .pair_key
            .lock()
            .map(|mut slot| consume_pair_key(&mut slot, provided_key))
            .unwrap_or(Err("lock_error"));
        if let Err(reason) = consume_res {
            let _ = check_and_record_auth_fail(&ctx.auth_failures, peer_ip, true);
            write_http_json(&mut stream, "403 Forbidden", &serde_json::json!({ "error": reason }));
            return;
        }
        check_and_record_auth_fail(&ctx.auth_failures, peer_ip, false);
        let (Ok(tok_bytes), Ok(code)) = (random_bytes::<32>(), generate_pair_code()) else {
            write_http_json(&mut stream, "500 Internal Server Error", &serde_json::json!({ "error": "rng_failed" }));
            return;
        };
        let session_token = hex_encode(&tok_bytes);
        let now_ms = crate::utils::get_now_ms();
        if let Ok(mut p) = ctx.pairing.lock() {
            p.status = ApprovalStatus::Pending;
            p.session_token = Some(session_token.clone());
            p.bound_ip = Some(peer_ip);
            p.device = Some(device.clone());
            p.code = Some(code.clone());
            p.requested_at = Some(Instant::now());
            p.requested_at_ms = now_ms;
        }
        if let Ok(mut last) = ctx.last_activity.lock() {
            *last = Instant::now();
        }
        ctx.phone_connected.store(false, Ordering::Relaxed);
        let pending_info = PendingApprovalInfo {
            mode: "lan".to_string(),
            device,
            peer: peer_ip.to_string(),
            code: code.clone(),
            requested_at_ms: now_ms,
        };
        let _ = ctx.app.emit("phone-drop-approval-request", &pending_info);
        write_http_json(
            &mut stream,
            "200 OK",
            &serde_json::json!({
                "sessionToken": session_token,
                "code": code,
                "status": "pending",
            }),
        );
        return;
    }

    // Allow direct streaming downloads via short-lived, IP-bound, per-file tickets
    // so mobile browsers can use native <a href="..." download> without buffering in JS RAM.
    if (method == "GET" || method == "HEAD") && path.starts_with("/api/file/") {
        let raw_id = &path["/api/file/".len()..];
        let id = percent_decode(raw_id);
        let dl_ticket = query.get("dl").map(String::as_str).unwrap_or("");
        let provided_token = if !header_token.is_empty() {
            header_token.as_str()
        } else {
            query.get("t").map(String::as_str).unwrap_or("")
        };
        let (pair_ok, status, ip_bound) = ctx
            .pairing
            .lock()
            .map(|mut p| {
                expire_lan_pending(&mut p);
                let ip_ok = p.bound_ip == Some(peer_ip);
                let tok_ok = !provided_token.is_empty()
                    && p.session_token
                        .as_deref()
                        .is_some_and(|expected| constant_time_eq(provided_token, expected));
                (ip_ok && tok_ok, p.status, ip_ok)
            })
            .unwrap_or((false, ApprovalStatus::None, false));
        let ticket_ok =
            ip_bound && verify_download_ticket(&ctx.download_tickets, dl_ticket, &id, peer_ip);

        if status != ApprovalStatus::Approved || (!pair_ok && !ticket_ok) {
            let _ = check_and_record_auth_fail(&ctx.auth_failures, peer_ip, true);
            write_http_response(
                &mut stream,
                "403 Forbidden",
                "text/plain; charset=utf-8",
                b"Forbidden",
            );
            return;
        }
        check_and_record_auth_fail(&ctx.auth_failures, peer_ip, false);
        if let Ok(mut last) = ctx.last_activity.lock() {
            *last = Instant::now();
        }
        let entry = ctx
            .shared_files
            .lock()
            .ok()
            .and_then(|g| g.iter().find(|f| f.id == id).cloned());
        let Some(shared) = entry else {
            write_http_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", b"Not found");
            return;
        };
        let Ok(mut file) = File::open(&shared.path) else {
            write_http_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", b"Missing file");
            return;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_secs(60)));
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let mime = guess_mime_type(&shared.name);
        let disp = format_content_disposition(&shared.name);

        let (status_line, start, end, extra_range_header) = if !header_range.is_empty() && len > 0 {
            if let Some((s, e)) = parse_single_range(&header_range, len) {
                (
                    "206 Partial Content",
                    s,
                    e,
                    format!("Content-Range: bytes {s}-{e}/{len}\r\n"),
                )
            } else {
                let hdr = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nAccept-Ranges: bytes\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = write_all_blocking(&mut stream, hdr.as_bytes());
                let _ = stream.flush();
                let _ = stream.shutdown(Shutdown::Write);
                return;
            }
        } else {
            ("200 OK", 0, len.saturating_sub(1), String::new())
        };
        let body_len = if len == 0 { 0 } else { end - start + 1 };
        let header = format!(
            "HTTP/1.1 {status_line}\r\nContent-Type: {mime}\r\nContent-Length: {body_len}\r\n{extra_range_header}Accept-Ranges: bytes\r\nContent-Disposition: {disp}\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        if write_all_blocking(&mut stream, header.as_bytes()).is_err() {
            return;
        }
        if method == "HEAD" || body_len == 0 {
            let _ = stream.flush();
            let _ = stream.shutdown(Shutdown::Write);
            return;
        }
        if start > 0 && file.seek(SeekFrom::Start(start)).is_err() {
            return;
        }
        let mut copy_buf = [0u8; 64 * 1024];
        let mut remaining = body_len;
        let mut sent_since_touch: u64 = 0;
        while remaining > 0 {
            let want = (remaining as usize).min(copy_buf.len());
            match file.read(&mut copy_buf[..want]) {
                Ok(0) => break,
                Ok(n) => {
                    if write_all_blocking(&mut stream, &copy_buf[..n]).is_err() {
                        break;
                    }
                    remaining -= n as u64;
                    sent_since_touch += n as u64;
                    if sent_since_touch >= 1024 * 1024 {
                        sent_since_touch = 0;
                        if let Ok(mut last) = ctx.last_activity.lock() {
                            *last = Instant::now();
                        }
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let _ = stream.flush();
        let _ = stream.shutdown(Shutdown::Write);
        return;
    }

    let provided_token = if !header_token.is_empty() {
        header_token.as_str()
    } else {
        query.get("t").map(String::as_str).unwrap_or("")
    };

    let pair_check = ctx
        .pairing
        .lock()
        .map(|mut p| {
            expire_lan_pending(&mut p);
            let tok_ok = p
                .session_token
                .as_deref()
                .is_some_and(|expected| constant_time_eq(provided_token, expected));
            let ip_ok = p.bound_ip == Some(peer_ip);
            (tok_ok && ip_ok, p.status, p.code.clone())
        })
        .unwrap_or((false, ApprovalStatus::None, None));

    if !pair_check.0 {
        let _ = check_and_record_auth_fail(&ctx.auth_failures, peer_ip, true);
        write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", b"Invalid token");
        return;
    }
    check_and_record_auth_fail(&ctx.auth_failures, peer_ip, false);

    if let Ok(mut last) = ctx.last_activity.lock() {
        *last = Instant::now();
    }

    if method == "GET" && path == "/api/pair-status" {
        let status_str = match pair_check.1 {
            ApprovalStatus::Pending => "pending",
            ApprovalStatus::Approved => "approved",
            _ => "rejected",
        };
        write_http_json(
            &mut stream,
            "200 OK",
            &serde_json::json!({ "status": status_str, "code": pair_check.2 }),
        );
        return;
    }

    // All Drop & Remote API routes strictly require explicit PC approval first.
    if pair_check.1 != ApprovalStatus::Approved {
        write_http_json(&mut stream, "403 Forbidden", &serde_json::json!({ "error": "approval_required" }));
        return;
    }

    if method == "GET" && path == "/api/state" {
        let files: Vec<serde_json::Value> = ctx
            .shared_files
            .lock()
            .map(|g| {
                g.iter()
                    .map(|f| {
                        let dl_ticket = issue_download_ticket(&ctx.download_tickets, &f.id, peer_ip);
                        serde_json::json!({
                            "id": f.id,
                            "name": f.name,
                            "size": f.size,
                            "dlTicket": dl_ticket,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let texts: Vec<serde_json::Value> = ctx
            .shared_texts
            .lock()
            .map(|g| {
                g.iter()
                    .map(|(id, text, ts)| serde_json::json!({ "id": id, "text": text, "timestampMs": ts }))
                    .collect()
            })
            .unwrap_or_default();
        write_http_json(
            &mut stream,
            "200 OK",
            &serde_json::json!({
                "files": files,
                "texts": texts,
                "remote": build_remote_status_json(),
            }),
        );
        return;
    }

    if method == "POST" && path == "/api/remote" {
        if content_length == 0 || content_length > REMOTE_MAX_BODY_BYTES {
            write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": "invalid_size" }));
            return;
        }
        let allowed = ctx
            .remote_limiter
            .lock()
            .map(|mut lim| lim.allow(Instant::now()))
            .unwrap_or(false);
        if !allowed {
            write_http_json(&mut stream, "429 Too Many Requests", &serde_json::json!({ "error": "rate_limited" }));
            return;
        }
        let mut body = buf[body_start..].to_vec();
        while (body.len() as u64) < content_length {
            let need = (content_length as usize - body.len()).min(chunk.len());
            match read_blocking(&mut stream, &mut chunk[..need]) {
                Ok(0) | Err(_) => return,
                Ok(n) => body.extend_from_slice(&chunk[..n]),
            }
        }
        body.truncate(content_length as usize);
        let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&body) else {
            write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": "invalid_json" }));
            return;
        };
        let action = parsed.get("action").and_then(|v| v.as_str()).unwrap_or("");
        let value = parsed.get("value").and_then(|v| v.as_f64());
        match execute_remote_action(&ctx.app, action, value) {
            Ok(remote) => {
                write_http_json(&mut stream, "200 OK", &serde_json::json!({ "ok": true, "remote": remote }));
            }
            Err(err) => {
                write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": err }));
            }
        }
        return;
    }

    if method == "POST" && path == "/api/upload" {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));
        if content_length == 0 || content_length > LAN_MAX_UPLOAD_BYTES {
            write_http_json(&mut stream, "413 Payload Too Large", &serde_json::json!({ "error": "invalid_size" }));
            return;
        }
        let prev_files = ctx.uploaded_files.load(Ordering::Relaxed);
        let prev_bytes = ctx.uploaded_bytes.load(Ordering::Relaxed);
        if prev_files >= LAN_MAX_SESSION_FILES
            || prev_bytes.saturating_add(content_length) > LAN_MAX_SESSION_BYTES
        {
            write_http_json(&mut stream, "429 Too Many Requests", &serde_json::json!({ "error": "session_quota_exceeded" }));
            return;
        }
        if header_expect.eq_ignore_ascii_case("100-continue") {
            let _ = write_all_blocking(&mut stream, b"HTTP/1.1 100 Continue\r\n\r\n");
            let _ = stream.flush();
        }
        let raw_name = query.get("name").map(String::as_str).unwrap_or("upload.bin");
        let safe_name = sanitize_upload_filename(raw_name);
        let dir = downloads_dir();
        let tmp_dest = dir.join(format!(
            ".kiro_tmp_{}_{}",
            NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed),
            safe_name
        ));
        let Ok(mut out) = File::create(&tmp_dest) else {
            write_http_json(&mut stream, "500 Internal Server Error", &serde_json::json!({ "error": "disk_error" }));
            return;
        };

        let mut remaining = content_length;
        let pre_read = &buf[body_start..];
        let take_pre = (pre_read.len() as u64).min(remaining) as usize;
        if take_pre > 0 {
            if out.write_all(&pre_read[..take_pre]).is_err() {
                drop(out);
                let _ = fs::remove_file(&tmp_dest);
                return;
            }
            remaining -= take_pre as u64;
        }
        let mut recv_since_touch: u64 = 0;
        while remaining > 0 {
            let to_read = (remaining as usize).min(chunk.len());
            match read_blocking(&mut stream, &mut chunk[..to_read]) {
                Ok(0) | Err(_) => {
                    drop(out);
                    let _ = fs::remove_file(&tmp_dest);
                    return;
                }
                Ok(n) => {
                    if out.write_all(&chunk[..n]).is_err() {
                        drop(out);
                        let _ = fs::remove_file(&tmp_dest);
                        return;
                    }
                    remaining -= n as u64;
                    recv_since_touch += n as u64;
                    if recv_since_touch >= 1024 * 1024 {
                        recv_since_touch = 0;
                        if let Ok(mut last) = ctx.last_activity.lock() {
                            *last = Instant::now();
                        }
                    }
                }
            }
        }
        let _ = out.flush();
        drop(out);
        // Reserve destination atomically to prevent concurrent same-name overwrites.
        let dest = {
            let mut chosen = None;
            let (stem, ext) = match safe_name.rsplit_once('.') {
                Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
                _ => (safe_name.as_str(), String::new()),
            };
            for i in 0..1000u32 {
                let candidate = if i == 0 {
                    dir.join(&safe_name)
                } else {
                    dir.join(format!("{stem} ({i}){ext}"))
                };
                match fs::hard_link(&tmp_dest, &candidate) {
                    Ok(_) => {
                        chosen = Some(candidate);
                        break;
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(_) => break,
                }
            }
            chosen.unwrap_or_else(|| unique_dest_path(&dir, &safe_name))
        };
        let hard_linked = dest.exists();
        if hard_linked {
            let _ = fs::remove_file(&tmp_dest);
        } else if fs::rename(&tmp_dest, &dest).is_err() {
            let _ = fs::remove_file(&tmp_dest);
            let _ = fs::remove_file(&dest);
            write_http_json(&mut stream, "500 Internal Server Error", &serde_json::json!({ "error": "save_failed" }));
            return;
        }
        ctx.uploaded_files.fetch_add(1, Ordering::Relaxed);
        ctx.uploaded_bytes.fetch_add(content_length, Ordering::Relaxed);

        let item = DropReceivedItem {
            id: format!("lan-f-{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed)),
            kind: "file".to_string(),
            name: dest
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or(safe_name),
            path: Some(dest.to_string_lossy().into_owned()),
            text: None,
            size: content_length,
            from: "phone".to_string(),
            mode: "lan".to_string(),
            timestamp_ms: crate::utils::get_now_ms(),
        };
        push_recent(&ctx.recent, item.clone());
        let _ = ctx.app.emit("phone-drop-event", &item);
        write_http_json(&mut stream, "200 OK", &serde_json::json!({ "ok": true, "name": item.name }));
        return;
    }

    if method == "POST" && path == "/api/text" {
        if content_length == 0 || content_length > LAN_MAX_TEXT_BYTES as u64 {
            write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": "invalid_size" }));
            return;
        }
        let mut body = buf[body_start..].to_vec();
        while (body.len() as u64) < content_length {
            let need = (content_length as usize - body.len()).min(chunk.len());
            match read_blocking(&mut stream, &mut chunk[..need]) {
                Ok(0) | Err(_) => return,
                Ok(n) => body.extend_from_slice(&chunk[..n]),
            }
        }
        body.truncate(content_length as usize);
        let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&body) else {
            write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": "invalid_json" }));
            return;
        };
        let text = parsed
            .get("text")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        if text.is_empty() {
            write_http_json(&mut stream, "400 Bad Request", &serde_json::json!({ "error": "empty_text" }));
            return;
        }

        let item = DropReceivedItem {
            id: format!("lan-t-{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed)),
            kind: "text".to_string(),
            name: text.chars().take(48).collect(),
            path: None,
            text: Some(text.clone()),
            size: text.len() as u64,
            from: "phone".to_string(),
            mode: "lan".to_string(),
            timestamp_ms: crate::utils::get_now_ms(),
        };
        push_recent(&ctx.recent, item.clone());
        let _ = ctx.app.emit("phone-drop-event", &item);
        write_http_json(&mut stream, "200 OK", &serde_json::json!({ "ok": true }));
        return;
    }

    write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not found");
}

// ---------------------------------------------------------------------------
// LAN Tauri Commands (FREE for everyone)
// ---------------------------------------------------------------------------

fn start_lan_inner(app: AppHandle) -> Result<LanSessionInfo, String> {
    {
        let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
        if let Some(ref existing) = *guard {
            if let Ok(mut last) = existing.last_activity.lock() {
                *last = Instant::now();
            }
            return Ok(lan_info_from(existing));
        }
    }

    let listener = TcpListener::bind("0.0.0.0:0").map_err(|e| format!("bind_failed: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("nonblocking_failed: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("local_addr_failed: {e}"))?
        .port();
    let lan_ip = detect_lan_ip().to_string();
    let initial_pair_key = hex_encode(&random_bytes::<16>()?);
    let initial_url = format!("http://{lan_ip}:{port}/#p={initial_pair_key}");
    let initial_qr_svg = render_qr_svg(&initial_url)?;

    let url = Arc::new(Mutex::new(initial_url));
    let qr_svg = Arc::new(Mutex::new(initial_qr_svg));
    let pair_key = Arc::new(Mutex::new(Some(initial_pair_key)));
    let pairing = Arc::new(Mutex::new(LanPairingState::default()));
    let download_tickets: DownloadTicketMap = Arc::new(Mutex::new(HashMap::new()));
    let remote_limiter = Arc::new(Mutex::new(RemoteRateLimiter::default()));
    let stop = Arc::new(AtomicBool::new(false));
    let phone_connected = Arc::new(AtomicBool::new(false));
    let last_activity = Arc::new(Mutex::new(Instant::now()));
    let shared_files = Arc::new(Mutex::new(Vec::new()));
    let shared_texts = Arc::new(Mutex::new(Vec::new()));
    let recent = Arc::new(Mutex::new(Vec::new()));

    let session = LanSession {
        url,
        lan_ip,
        port,
        qr_svg,
        pair_key: Arc::clone(&pair_key),
        pairing: Arc::clone(&pairing),
        download_tickets: Arc::clone(&download_tickets),
        phone_connected: Arc::clone(&phone_connected),
        stop: Arc::clone(&stop),
        last_activity: Arc::clone(&last_activity),
        shared_files: Arc::clone(&shared_files),
        shared_texts: Arc::clone(&shared_texts),
        recent: Arc::clone(&recent),
    };
    let info = lan_info_from(&session);

    if let Ok(mut guard) = lan_store().lock() {
        *guard = Some(session);
    }

    let app_for_thread = app.clone();
    let per_ip_conns: Arc<Mutex<HashMap<IpAddr, usize>>> = Arc::new(Mutex::new(HashMap::new()));
    let ctx = Arc::new(LanConnCtx {
        app,
        pair_key,
        pairing,
        download_tickets,
        remote_limiter,
        phone_connected,
        last_activity,
        shared_files,
        shared_texts,
        recent,
        auth_failures: Arc::new(Mutex::new(HashMap::new())),
        uploaded_bytes: Arc::new(AtomicU64::new(0)),
        uploaded_files: Arc::new(AtomicUsize::new(0)),
    });

    std::thread::Builder::new()
        .name("kiro-drop-lan".into())
        .spawn(move || {
            let mut timed_out = false;
            while !stop.load(Ordering::Relaxed) && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
                let elapsed = ctx
                    .last_activity
                    .lock()
                    .map(|t| t.elapsed())
                    .unwrap_or(Duration::ZERO);
                if elapsed >= LAN_IDLE_TIMEOUT {
                    timed_out = true;
                    break;
                }
                match listener.accept() {
                    Ok((stream, addr)) => {
                        let peer_ip = addr.ip();
                        if !is_lan_ip(peer_ip) || is_auth_blocked(&ctx.auth_failures, peer_ip) {
                            continue;
                        }
                        let ip_allowed = per_ip_conns
                            .lock()
                            .map(|mut map| {
                                let count = map.entry(peer_ip).or_insert(0);
                                if *count >= LAN_MAX_CONNS_PER_IP {
                                    false
                                } else {
                                    *count += 1;
                                    true
                                }
                            })
                            .unwrap_or(false);
                        if !ip_allowed {
                            continue;
                        }
                        if LAN_ACTIVE_CONNS.fetch_add(1, Ordering::SeqCst) >= LAN_MAX_CONNS {
                            LAN_ACTIVE_CONNS.fetch_sub(1, Ordering::SeqCst);
                            if let Ok(mut map) = per_ip_conns.lock() {
                                if let Some(count) = map.get_mut(&peer_ip) {
                                    if *count <= 1 { map.remove(&peer_ip); } else { *count -= 1; }
                                }
                            }
                            continue;
                        }
                        let guard = ActiveConnGuard {
                            ip: peer_ip,
                            per_ip: Arc::clone(&per_ip_conns),
                        };
                        let c = Arc::clone(&ctx);
                        std::thread::spawn(move || {
                            let _guard = guard;
                            handle_lan_client(stream, peer_ip, &c);
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        let sleep_ms = if crate::power_mode::battery_lite() {
                            320
                        } else if elapsed >= Duration::from_secs(15) {
                            220
                        } else {
                            80
                        };
                        std::thread::sleep(Duration::from_millis(sleep_ms));
                    }
                    Err(_) => {
                        std::thread::sleep(Duration::from_millis(120));
                    }
                }
            }
            let mut removed = false;
            if let Ok(mut guard) = lan_store().lock() {
                if let Some(ref s) = *guard {
                    if Arc::ptr_eq(&s.stop, &stop) {
                        *guard = None;
                        removed = true;
                    }
                }
            }
            if removed && timed_out {
                let _ = app_for_thread.emit("phone-drop-lan-closed", ());
            }
        })
        .ok();

    Ok(info)
}

#[tauri::command]
pub async fn phone_drop_start_lan(app: AppHandle) -> Result<LanSessionInfo, String> {
    tauri::async_runtime::spawn_blocking(move || start_lan_inner(app))
        .await
        .map_err(|e| format!("lan_start_task: {e}"))?
}

#[tauri::command]
pub fn phone_drop_stop_lan(app: AppHandle) {
    let mut removed = false;
    if let Ok(mut guard) = lan_store().lock() {
        if let Some(session) = guard.take() {
            session.stop.store(true, Ordering::Relaxed);
            removed = true;
        }
    }
    if removed {
        let _ = app.emit("phone-drop-lan-closed", ());
    }
}

#[tauri::command]
pub fn phone_drop_lan_add_files(app: AppHandle, paths: Vec<String>) -> Result<LanSessionInfo, String> {
    let _ = start_lan_inner(app)?;
    let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
    let Some(ref session) = *guard else {
        return Err("lan_not_active".to_string());
    };
    if let Ok(mut last) = session.last_activity.lock() {
        *last = Instant::now();
    }
    if let Ok(mut list) = session.shared_files.lock() {
        let mut valid_count = 0usize;
        for raw in &paths {
            let p = Path::new(raw);
            if !p.is_file() {
                continue;
            }
            valid_count += 1;
            if list.iter().any(|existing| existing.path == *raw) {
                continue;
            }
            let size = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "file".to_string());
            let id = format!("f{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed));
            list.push(DropSharedFile { id, name, path: raw.clone(), size });
        }
        if !paths.is_empty() && valid_count == 0 {
            return Err("file_not_found".to_string());
        }
    }
    Ok(lan_info_from(session))
}

#[tauri::command]
pub fn phone_drop_lan_remove_file(id: String) -> Result<(), String> {
    let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
    if let Some(ref session) = *guard {
        if let Ok(mut list) = session.shared_files.lock() {
            list.retain(|f| f.id != id);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn phone_drop_lan_send_text(app: AppHandle, text: String) -> Result<LanSessionInfo, String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("empty_text".to_string());
    }
    if trimmed.len() > LAN_MAX_TEXT_BYTES {
        return Err("text_too_large".to_string());
    }
    let _ = start_lan_inner(app)?;
    let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
    let Some(ref session) = *guard else {
        return Err("lan_not_active".to_string());
    };
    if let Ok(mut last) = session.last_activity.lock() {
        *last = Instant::now();
    }
    let now = crate::utils::get_now_ms();
    let id = format!("t{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed));
    if let Ok(mut texts) = session.shared_texts.lock() {
        texts.insert(0, (id.clone(), trimmed.clone(), now));
        if texts.len() > 15 {
            texts.truncate(15);
        }
    }
    push_recent(
        &session.recent,
        DropReceivedItem {
            id,
            kind: "text".to_string(),
            name: trimmed.chars().take(48).collect(),
            path: None,
            text: Some(trimmed),
            size: 0,
            from: "pc".to_string(),
            mode: "lan".to_string(),
            timestamp_ms: now,
        },
    );
    Ok(lan_info_from(session))
}

#[tauri::command]
pub fn phone_drop_state() -> PhoneDropSnapshot {
    let lan = lan_store()
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(lan_info_from));
    let cloud = cloud_store()
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(cloud_info_from));
    PhoneDropSnapshot {
        lan,
        cloud,
        downloads_dir: downloads_dir().to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub fn phone_drop_open_folder() -> Result<(), String> {
    let dir = downloads_dir();
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn phone_drop_rotate_lan_qr(app: AppHandle) -> Result<LanSessionInfo, String> {
    let new_pair_key = hex_encode(&random_bytes::<16>()?);
    let info = {
        let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
        let Some(ref session) = *guard else {
            return start_lan_inner(app);
        };
        let new_url = format!("http://{}:{}/#p={new_pair_key}", session.lan_ip, session.port);
        let new_qr = render_qr_svg(&new_url)?;
        if let Ok(mut u) = session.url.lock() {
            *u = new_url;
        }
        if let Ok(mut q) = session.qr_svg.lock() {
            *q = new_qr;
        }
        if let Ok(mut k) = session.pair_key.lock() {
            *k = Some(new_pair_key);
        }
        if let Ok(mut p) = session.pairing.lock() {
            *p = LanPairingState::default();
        }
        if let Ok(mut tickets) = session.download_tickets.lock() {
            tickets.clear();
        }
        if let Ok(mut last) = session.last_activity.lock() {
            *last = Instant::now();
        }
        session.phone_connected.store(false, Ordering::Relaxed);
        lan_info_from(session)
    };
    Ok(info)
}

#[tauri::command]
pub async fn phone_drop_approve_device(app: AppHandle, mode: String) -> Result<PhoneDropSnapshot, String> {
    if mode == "lan" {
        let approved = {
            let guard = lan_store().lock().map_err(|_| "lock_error".to_string())?;
            if let Some(ref session) = *guard {
                let mut ok = false;
                if let Ok(mut p) = session.pairing.lock() {
                    expire_lan_pending(&mut p);
                    if p.status == ApprovalStatus::Pending && p.session_token.is_some() {
                        p.status = ApprovalStatus::Approved;
                        p.requested_at = None;
                        ok = true;
                    }
                }
                if ok {
                    session.phone_connected.store(true, Ordering::Relaxed);
                    if let Ok(mut last) = session.last_activity.lock() {
                        *last = Instant::now();
                    }
                }
                ok
            } else {
                false
            }
        };
        if approved {
            let _ = app.emit("phone-drop-connected", true);
        }
    } else if mode == "cloud" {
        let send_ctx = {
            let guard = cloud_store().lock().map_err(|_| "lock_error".to_string())?;
            if let Some(ref session) = *guard {
                let mut code_opt = None;
                if let Ok(mut p) = session.pairing.lock() {
                    expire_cloud_pending(&mut p);
                    if p.status == ApprovalStatus::Pending {
                        p.status = ApprovalStatus::Approved;
                        p.requested_at = None;
                        code_opt = p.code.clone();
                    }
                }
                code_opt.map(|code| {
                    (
                        session.room_id.clone(),
                        session.room_token.clone(),
                        session.aes_key,
                        code,
                    )
                })
            } else {
                None
            }
        };
        if let Some((room_id, room_token, aes_key, code)) = send_ctx {
            let _ = app.emit("phone-drop-connected", true);
            let ack = serde_json::json!({ "approved": true, "code": code });
            let ack_bytes = serde_json::to_vec(&ack).unwrap_or_default();
            let status_bytes = serde_json::to_vec(&build_remote_status_json()).unwrap_or_default();
            tauri::async_runtime::spawn(async move {
                let _ = upload_cloud_item(
                    &room_id,
                    &room_token,
                    &aes_key,
                    "pair_ack",
                    serde_json::json!({ "type": "pair_ack" }),
                    &ack_bytes,
                )
                .await;
                let _ = upload_cloud_item(
                    &room_id,
                    &room_token,
                    &aes_key,
                    "status",
                    serde_json::json!({ "type": "status" }),
                    &status_bytes,
                )
                .await;
            });
        }
    }
    Ok(phone_drop_state())
}

#[tauri::command]
pub async fn phone_drop_reject_device(app: AppHandle, mode: String) -> Result<PhoneDropSnapshot, String> {
    if mode == "lan" {
        if let Ok(guard) = lan_store().lock() {
            if let Some(ref session) = *guard {
                if let Ok(mut p) = session.pairing.lock() {
                    p.status = ApprovalStatus::Rejected;
                    p.session_token = None;
                    p.bound_ip = None;
                    p.device = None;
                    p.code = None;
                    p.requested_at = None;
                }
                if let Ok(mut tickets) = session.download_tickets.lock() {
                    tickets.clear();
                }
                session.phone_connected.store(false, Ordering::Relaxed);
            }
        }
    } else if mode == "cloud" {
        let send_ctx = {
            let guard = cloud_store().lock().ok();
            guard.and_then(|g| {
                g.as_ref().map(|s| {
                    if let Ok(mut p) = s.pairing.lock() {
                        p.status = ApprovalStatus::Rejected;
                        p.device = None;
                        p.code = None;
                        p.requested_at = None;
                    }
                    (s.room_id.clone(), s.room_token.clone(), s.aes_key)
                })
            })
        };
        if let Some((room_id, room_token, aes_key)) = send_ctx {
            let ack_bytes = serde_json::to_vec(&serde_json::json!({ "approved": false })).unwrap_or_default();
            let _ = upload_cloud_item(
                &room_id,
                &room_token,
                &aes_key,
                "pair_ack",
                serde_json::json!({ "type": "pair_ack" }),
                &ack_bytes,
            )
            .await;
            let _ = phone_drop_stop_cloud(app).await;
        }
    }
    Ok(phone_drop_state())
}

// ---------------------------------------------------------------------------
// Lifetime Cloud E2EE Drop + Live Universal Clipboard (Server-Gated!)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRoomReply {
    room_id: String,
    room_token: String,
    #[serde(default)]
    pc_token: Option<String>,
    #[serde(default)]
    pair_token: Option<String>,
    expires_at: i64,
    share_base_url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloudStateReply {
    items: Vec<CloudRemoteItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloudRemoteItem {
    id: String,
    kind: String,
    from: String,
    enc_meta_b64: String,
    iv_b64: String,
    size: u64,
    created_at: i64,
}

#[tauri::command]
pub fn phone_drop_has_lifetime_key(app: AppHandle) -> bool {
    crate::commands::find_lifetime_license_key(&app).is_some()
}

#[allow(clippy::too_many_arguments)]
fn spawn_cloud_poller(
    room_id: String,
    room_token: String,
    aes_key: [u8; 32],
    pairing: Arc<Mutex<CloudPairingState>>,
    stop: Arc<AtomicBool>,
    recent: Arc<Mutex<Vec<DropReceivedItem>>>,
    seen_ids: Arc<Mutex<HashSet<String>>>,
    app: AppHandle,
) {
    tauri::async_runtime::spawn(async move {
        let Ok(client) = cloud_http() else { return };
        let state_url = format!("{DROP_WORKER_BASE}/v1/drop/room/{room_id}/state");
        let max_blob_bytes = (CLOUD_MAX_FILE_BYTES as usize).saturating_add(128);
        let mut retry_counts: HashMap<String, u8> = HashMap::new();
        let mut seen_cmd_ids: HashSet<String> = HashSet::new();
        let mut remote_limiter = RemoteRateLimiter::default();
        let mut last_remote_at: Option<Instant> = None;
        let mut last_status_push = Instant::now() - Duration::from_secs(60);
        let mut last_status_json = String::new();
        while !stop.load(Ordering::Relaxed) && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            let (is_pending, is_approved) = pairing
                .lock()
                .map(|mut p| {
                    expire_cloud_pending(&mut p);
                    (p.status == ApprovalStatus::Pending, p.status == ApprovalStatus::Approved)
                })
                .unwrap_or((false, false));
            let remote_hot = last_remote_at.is_some_and(|t| t.elapsed() < Duration::from_secs(15));
            let sleep_ms = if is_pending || remote_hot {
                850
            } else if crate::power_mode::battery_lite() {
                4500
            } else if is_approved {
                1800
            } else {
                3000
            };
            tokio::time::sleep(Duration::from_millis(sleep_ms)).await;
            if stop.load(Ordering::Relaxed) {
                break;
            }
            let resp = client
                .get(&state_url)
                .header("X-Drop-Token", &room_token)
                .send()
                .await;
            let Ok(resp) = resp else { continue };
            if resp.status().as_u16() == 404 || resp.status().as_u16() == 410 || resp.status().as_u16() == 403 {
                stop.store(true, Ordering::Relaxed);
                CLOUD_LIVE_CLIPBOARD.store(false, Ordering::Relaxed);
                if let Ok(mut g) = cloud_store().lock() {
                    if let Some(ref s) = *g {
                        if Arc::ptr_eq(&s.stop, &stop) {
                            *g = None;
                        }
                    }
                }
                let _ = app.emit("phone-drop-cloud-closed", ());
                break;
            }
            if !resp.status().is_success() {
                continue;
            }
            let Ok(state) = resp.json::<CloudStateReply>().await else { continue };

            let mut pushed_status_this_tick = false;
            for item in state.items {
                if item.from != "phone" || !is_valid_drop_id(&item.id) {
                    continue;
                }
                let already_seen = seen_ids
                    .lock()
                    .map(|s| s.contains(&item.id))
                    .unwrap_or(false);
                if already_seen {
                    continue;
                }

                let Ok(iv_vec) = URL_SAFE_NO_PAD.decode(&item.iv_b64) else {
                    if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    continue;
                };
                if iv_vec.len() != 12 {
                    if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    continue;
                }
                let mut iv = [0u8; 12];
                iv.copy_from_slice(&iv_vec);

                let blob_url = format!("{DROP_WORKER_BASE}/v1/drop/room/{room_id}/blob/{}", item.id);
                let blob_resp = client
                    .get(&blob_url)
                    .header("X-Drop-Token", &room_token)
                    .send()
                    .await;
                let mut blob_resp = match blob_resp {
                    Ok(r) if r.status().is_success() => r,
                    _ => {
                        let tries = retry_counts.entry(item.id.clone()).or_insert(0);
                        *tries = tries.saturating_add(1);
                        if *tries >= 3 {
                            if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                        }
                        continue;
                    }
                };
                if blob_resp.content_length().is_some_and(|n| n as usize > max_blob_bytes) {
                    if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    continue;
                }
                let mut cipher = Vec::new();
                let mut too_big = false;
                let mut read_err = false;
                loop {
                    match blob_resp.chunk().await {
                        Ok(Some(c)) => {
                            if cipher.len() + c.len() > max_blob_bytes {
                                too_big = true;
                                break;
                            }
                            cipher.extend_from_slice(&c);
                        }
                        Ok(None) => break,
                        Err(_) => {
                            read_err = true;
                            break;
                        }
                    }
                }
                if too_big {
                    if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    continue;
                }
                if read_err {
                    let tries = retry_counts.entry(item.id.clone()).or_insert(0);
                    *tries = tries.saturating_add(1);
                    if *tries >= 3 {
                        if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    }
                    continue;
                }
                let Ok(plain) = aes_decrypt(&aes_key, &iv, &cipher) else {
                    if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                    continue;
                };

                let mut processed = false;
                if item.kind == "pair_req" {
                    if let Ok(req) = serde_json::from_slice::<serde_json::Value>(&plain) {
                        let device = sanitize_device_label(
                            req.get("device").and_then(|v| v.as_str()).unwrap_or("Phone"),
                        );
                        let raw_code = req.get("code").and_then(|v| v.as_str()).unwrap_or("");
                        let code = if raw_code.len() == 4 && raw_code.bytes().all(|b| b.is_ascii_digit()) {
                            raw_code.to_string()
                        } else {
                            generate_pair_code().unwrap_or_else(|_| "0000".to_string())
                        };
                        let now_ms = crate::utils::get_now_ms();
                        let should_emit = pairing
                            .lock()
                            .map(|mut p| {
                                if p.status == ApprovalStatus::Approved {
                                    false
                                } else {
                                    p.status = ApprovalStatus::Pending;
                                    p.device = Some(device.clone());
                                    p.code = Some(code.clone());
                                    p.requested_at = Some(Instant::now());
                                    p.requested_at_ms = now_ms;
                                    true
                                }
                            })
                            .unwrap_or(false);
                        if should_emit {
                            let info = PendingApprovalInfo {
                                mode: "cloud".to_string(),
                                device,
                                peer: "E2EE Cloud".to_string(),
                                code,
                                requested_at_ms: now_ms,
                            };
                            let _ = app.emit("phone-drop-approval-request", &info);
                        }
                    }
                    processed = true;
                } else if item.kind == "remote" {
                    let approved = pairing
                        .lock()
                        .map(|mut p| {
                            expire_cloud_pending(&mut p);
                            p.status == ApprovalStatus::Approved
                        })
                        .unwrap_or(false);
                    if approved {
                        if let Ok(cmd) = serde_json::from_slice::<serde_json::Value>(&plain) {
                            let cmd_id = cmd.get("cmdId").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            let action = cmd.get("action").and_then(|v| v.as_str()).unwrap_or("");
                            let value = cmd.get("value").and_then(|v| v.as_f64());
                            let ts = cmd.get("ts").and_then(|v| v.as_i64()).unwrap_or(0);
                            let now_ms = crate::utils::get_now_ms();
                            let fresh = ts == 0 || (now_ms - ts).abs() <= REMOTE_CMD_MAX_AGE_MS;
                            let dup = !cmd_id.is_empty() && !seen_cmd_ids.insert(cmd_id);
                            if seen_cmd_ids.len() > 256 {
                                seen_cmd_ids.clear();
                            }
                            if fresh && !dup && remote_limiter.allow(Instant::now()) {
                                if let Ok(status_val) = execute_remote_action(&app, action, value) {
                                    last_remote_at = Some(Instant::now());
                                    let serialized = serde_json::to_string(&status_val).unwrap_or_default();
                                    let _ = upload_cloud_item(
                                        &room_id,
                                        &room_token,
                                        &aes_key,
                                        "status",
                                        serde_json::json!({ "type": "status" }),
                                        serialized.as_bytes(),
                                    )
                                    .await;
                                    last_status_json = serialized;
                                    last_status_push = Instant::now();
                                    pushed_status_this_tick = true;
                                }
                            }
                        }
                    }
                    processed = true;
                } else if item.kind == "clip" {
                    let Ok(text) = String::from_utf8(plain) else {
                        if let Ok(mut s) = seen_ids.lock() { s.insert(item.id.clone()); }
                        continue;
                    };
                    let text = text.trim().to_string();
                    if text.is_empty() {
                        processed = true;
                    } else {
                        if let Ok(mut guard) = last_remote_clip().lock() {
                            *guard = Some((text.clone(), Instant::now()));
                        }
                        #[cfg(kiro_windows)]
                        unsafe {
                            let _ = crate::clipboard::write_clipboard_unicode(&text);
                        }
                        let ev = DropReceivedItem {
                            id: item.id.clone(),
                            kind: "text".to_string(),
                            name: text.chars().take(48).collect(),
                            path: None,
                            text: Some(text),
                            size: item.size,
                            from: "phone".to_string(),
                            mode: "cloud".to_string(),
                            timestamp_ms: item.created_at,
                        };
                        push_recent(&recent, ev.clone());
                        let _ = app.emit("phone-drop-event", &ev);
                        processed = true;
                    }
                } else if item.kind == "file" {
                    let mut filename = "kiro-file".to_string();
                    if let Ok(meta_cipher) = URL_SAFE_NO_PAD.decode(&item.enc_meta_b64) {
                        let meta_iv = meta_iv_from(&iv);
                        if let Ok(meta_plain) = aes_decrypt(&aes_key, &meta_iv, &meta_cipher) {
                            if let Ok(meta_val) = serde_json::from_slice::<serde_json::Value>(&meta_plain) {
                                if let Some(n) = meta_val.get("name").and_then(|v| v.as_str()) {
                                    filename = sanitize_upload_filename(n);
                                }
                            }
                        }
                    }
                    let plain_len = plain.len() as u64;
                    let fname_clone = filename.clone();
                    let write_res = tauri::async_runtime::spawn_blocking(move || {
                        let dir = downloads_dir();
                        let dest = unique_dest_path(&dir, &fname_clone);
                        fs::write(&dest, &plain).map(|_| dest)
                    })
                    .await;
                    if let Ok(Ok(dest)) = write_res {
                        let ev = DropReceivedItem {
                            id: item.id.clone(),
                            kind: "file".to_string(),
                            name: dest
                                .file_name()
                                .map(|n| n.to_string_lossy().into_owned())
                                .unwrap_or(filename),
                            path: Some(dest.to_string_lossy().into_owned()),
                            text: None,
                            size: plain_len,
                            from: "phone".to_string(),
                            mode: "cloud".to_string(),
                            timestamp_ms: item.created_at,
                        };
                        push_recent(&recent, ev.clone());
                        let _ = app.emit("phone-drop-event", &ev);
                        processed = true;
                    }
                } else {
                    processed = true;
                }
                if processed {
                    retry_counts.remove(&item.id);
                    if let Ok(mut s) = seen_ids.lock() {
                        s.insert(item.id);
                    }
                } else {
                    let tries = retry_counts.entry(item.id.clone()).or_insert(0);
                    *tries = tries.saturating_add(1);
                    if *tries >= 3 {
                        if let Ok(mut s) = seen_ids.lock() { s.insert(item.id); }
                    }
                }
            }

            if !pushed_status_this_tick
                && is_approved
                && last_status_push.elapsed() >= Duration::from_secs(6)
            {
                let status_val = build_remote_status_json();
                let serialized = serde_json::to_string(&status_val).unwrap_or_default();
                if serialized != last_status_json {
                    let _ = upload_cloud_item(
                        &room_id,
                        &room_token,
                        &aes_key,
                        "status",
                        serde_json::json!({ "type": "status" }),
                        serialized.as_bytes(),
                    )
                    .await;
                    last_status_json = serialized;
                }
                last_status_push = Instant::now();
            }
        }
    });
}

#[tauri::command]
pub async fn phone_drop_start_cloud(app: AppHandle) -> Result<CloudSessionInfo, String> {
    let _start_guard = cloud_start_lock().lock().await;
    {
        if let Ok(guard) = cloud_store().lock() {
            if let Some(ref existing) = *guard {
                if crate::utils::get_now_ms() < existing.expires_at {
                    return Ok(cloud_info_from(existing));
                }
            }
        }
    }

    // Real gate lives on the Cloudflare Worker (Polar check -> 403 for non-Lifetime).
    let key = crate::commands::find_lifetime_license_key(&app)
        .ok_or_else(|| "lifetime_required".to_string())?;
    let client = cloud_http()?;
    let resp = client
        .post(format!("{DROP_WORKER_BASE}/v1/drop/room"))
        .json(&serde_json::json!({ "key": key }))
        .send()
        .await
        .map_err(|e| format!("network_error: {e}"))?;

    if resp.status().as_u16() == 403 {
        return Err("lifetime_required".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("cloud_http_{}", resp.status().as_u16()));
    }

    let created = resp
        .json::<CreateRoomReply>()
        .await
        .map_err(|e| format!("cloud_parse_error: {e}"))?;

    if !is_valid_drop_id(&created.room_id) {
        return Err("cloud_invalid_room_id".to_string());
    }
    let share_base = if created.share_base_url.starts_with(DROP_WORKER_BASE) {
        created.share_base_url.as_str()
    } else {
        return Err("cloud_invalid_share_url".to_string());
    };

    let pc_token = created.pc_token.unwrap_or(created.room_token);
    let qr_token = created.pair_token.unwrap_or_else(|| pc_token.clone());

    let aes_key = random_bytes::<32>()?;
    let key_b64 = URL_SAFE_NO_PAD.encode(aes_key);
    let share_url = format!(
        "{}{}?t={}#k={}",
        share_base, created.room_id, qr_token, key_b64
    );
    let qr_svg = render_qr_svg(&share_url)?;

    let pairing = Arc::new(Mutex::new(CloudPairingState::default()));
    let stop = Arc::new(AtomicBool::new(false));
    let recent = Arc::new(Mutex::new(Vec::new()));
    let seen_ids = Arc::new(Mutex::new(HashSet::new()));

    let session = CloudSession {
        room_id: created.room_id.clone(),
        room_token: pc_token.clone(),
        aes_key,
        share_url,
        qr_svg,
        expires_at: created.expires_at,
        pairing: Arc::clone(&pairing),
        stop: Arc::clone(&stop),
        recent: Arc::clone(&recent),
        app: app.clone(),
    };
    let info = cloud_info_from(&session);

    if let Ok(mut guard) = cloud_store().lock() {
        if let Some(old) = guard.take() {
            old.stop.store(true, Ordering::Relaxed);
        }
        *guard = Some(session);
    }

    spawn_cloud_poller(
        created.room_id,
        pc_token,
        aes_key,
        pairing,
        stop,
        recent,
        seen_ids,
        app,
    );

    Ok(info)
}

#[tauri::command]
pub async fn phone_drop_stop_cloud(app: AppHandle) -> Result<(), String> {
    CLOUD_LIVE_CLIPBOARD.store(false, Ordering::Relaxed);
    let removed = cloud_store().lock().ok().and_then(|mut g| g.take());
    if let Some(session) = removed {
        session.stop.store(true, Ordering::Relaxed);
        let _ = app.emit("phone-drop-cloud-closed", ());
        if let Ok(client) = cloud_http() {
            let _ = client
                .delete(format!("{DROP_WORKER_BASE}/v1/drop/room/{}", session.room_id))
                .header("X-Drop-Token", &session.room_token)
                .send()
                .await;
        }
    }
    Ok(())
}

async fn upload_cloud_item(
    room_id: &str,
    room_token: &str,
    aes_key: &[u8; 32],
    kind: &str,
    meta_json: serde_json::Value,
    plaintext: &[u8],
) -> Result<(), String> {
    let iv = random_bytes::<12>()?;
    let cipher = aes_encrypt(aes_key, &iv, plaintext)?;
    let meta_iv = meta_iv_from(&iv);
    let meta_bytes = serde_json::to_vec(&meta_json).map_err(|e| e.to_string())?;
    let meta_cipher = aes_encrypt(aes_key, &meta_iv, &meta_bytes)?;

    let iv_b64 = URL_SAFE_NO_PAD.encode(iv);
    let enc_meta_b64 = URL_SAFE_NO_PAD.encode(meta_cipher);
    let url = format!(
        "{DROP_WORKER_BASE}/v1/drop/room/{room_id}/item?kind={kind}&from=pc&iv={iv_b64}&encMeta={enc_meta_b64}"
    );
    let client = cloud_http()?;
    let resp = client
        .post(url)
        .header("X-Drop-Token", room_token)
        .header("Content-Type", "application/octet-stream")
        .body(cipher)
        .send()
        .await
        .map_err(|e| format!("cloud_upload_error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("cloud_upload_http_{}", resp.status().as_u16()));
    }
    Ok(())
}

#[tauri::command]
pub async fn phone_drop_cloud_send_text(text: String) -> Result<(), String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("empty_text".to_string());
    }
    if trimmed.len() > CLOUD_MAX_CLIP_BYTES {
        return Err("text_too_large".to_string());
    }
    let (room_id, room_token, aes_key, recent, app) = {
        let guard = cloud_store().lock().map_err(|_| "lock_error".to_string())?;
        let Some(ref s) = *guard else {
            return Err("cloud_not_active".to_string());
        };
        (
            s.room_id.clone(),
            s.room_token.clone(),
            s.aes_key,
            Arc::clone(&s.recent),
            s.app.clone(),
        )
    };

    upload_cloud_item(
        &room_id,
        &room_token,
        &aes_key,
        "clip",
        serde_json::json!({ "type": "clip" }),
        trimmed.as_bytes(),
    )
    .await?;

    let ev = DropReceivedItem {
        id: format!("pc-c-{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed)),
        kind: "text".to_string(),
        name: trimmed.chars().take(48).collect(),
        path: None,
        text: Some(trimmed),
        size: 0,
        from: "pc".to_string(),
        mode: "cloud".to_string(),
        timestamp_ms: crate::utils::get_now_ms(),
    };
    push_recent(&recent, ev.clone());
    let _ = app.emit("phone-drop-event", &ev);
    Ok(())
}

#[tauri::command]
pub async fn phone_drop_cloud_send_files(paths: Vec<String>) -> Result<usize, String> {
    let (room_id, room_token, aes_key, recent, app) = {
        let guard = cloud_store().lock().map_err(|_| "lock_error".to_string())?;
        let Some(ref s) = *guard else {
            return Err("cloud_not_active".to_string());
        };
        (
            s.room_id.clone(),
            s.room_token.clone(),
            s.aes_key,
            Arc::clone(&s.recent),
            s.app.clone(),
        )
    };

    let mut sent = 0usize;
    for raw in paths {
        let raw_read = raw.clone();
        let read_res = tokio::task::spawn_blocking(move || -> Result<Option<(String, Vec<u8>)>, String> {
            let p = PathBuf::from(&raw_read);
            let Ok(meta) = fs::metadata(&p) else { return Ok(None) };
            if !meta.is_file() {
                return Err("file_not_found".to_string());
            }
            if meta.len() == 0 {
                return Err("empty_file".to_string());
            }
            if meta.len() > CLOUD_MAX_FILE_BYTES {
                return Err("file_too_large_for_cloud".to_string());
            }
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "file".to_string());
            let bytes = fs::read(&p).map_err(|e| format!("read_error: {e}"))?;
            Ok(Some((name, bytes)))
        })
        .await
        .map_err(|e| format!("read_join_error: {e}"))??;

        let Some((name, bytes)) = read_res else { continue };
        let mime = guess_mime_type(&name);
        upload_cloud_item(
            &room_id,
            &room_token,
            &aes_key,
            "file",
            serde_json::json!({ "name": name, "mime": mime, "size": bytes.len() }),
            &bytes,
        )
        .await?;
        let ev = DropReceivedItem {
            id: format!("pc-f-{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed)),
            kind: "file".to_string(),
            name,
            path: Some(raw),
            text: None,
            size: bytes.len() as u64,
            from: "pc".to_string(),
            mode: "cloud".to_string(),
            timestamp_ms: crate::utils::get_now_ms(),
        };
        push_recent(&recent, ev.clone());
        let _ = app.emit("phone-drop-event", &ev);
        sent += 1;
    }
    Ok(sent)
}

#[tauri::command]
pub fn phone_drop_set_live_clipboard(enabled: bool) -> Result<bool, String> {
    if enabled {
        let active = cloud_store()
            .lock()
            .map(|g| g.is_some())
            .unwrap_or(false);
        if !active {
            CLOUD_LIVE_CLIPBOARD.store(false, Ordering::Relaxed);
            return Err("cloud_not_active".to_string());
        }
    }
    CLOUD_LIVE_CLIPBOARD.store(enabled, Ordering::Relaxed);
    Ok(enabled)
}

/// Called from `clipboard.rs` when the PC clipboard text changes.
/// Single atomic load when Live Universal Clipboard is off.
pub fn on_pc_clipboard_changed(text: &str) {
    if !CLOUD_LIVE_CLIPBOARD.load(Ordering::Relaxed) {
        return;
    }
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > CLOUD_MAX_CLIP_BYTES {
        return;
    }
    // Loop prevention: do not echo back text we just received from the phone.
    if let Ok(mut guard) = last_remote_clip().lock() {
        if let Some((ref last, at)) = *guard {
            if last == trimmed && at.elapsed() < Duration::from_secs(10) {
                return;
            }
        }
        *guard = None;
    }
    let owned = trimmed.to_string();
    tauri::async_runtime::spawn(async move {
        let _ = phone_drop_cloud_send_text(owned).await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_blocks_traversal_and_reserved_names() {
        assert_eq!(sanitize_upload_filename("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_upload_filename("C:\\Users\\x\\evil:name?.png"), "evil_name_.png");
        assert!(sanitize_upload_filename("CON.txt").starts_with("file_"));
        assert!(sanitize_upload_filename("nul").starts_with("file_"));
        assert_eq!(sanitize_upload_filename("   "), "file");
        assert_eq!(sanitize_upload_filename("photo.jpg"), "photo.jpg");
    }

    #[test]
    fn lan_ip_filter_allows_private_and_blocks_public() {
        assert!(is_lan_ip("192.168.1.42".parse().unwrap()));
        assert!(is_lan_ip("10.0.0.5".parse().unwrap()));
        assert!(is_lan_ip("172.16.4.9".parse().unwrap()));
        assert!(is_lan_ip("127.0.0.1".parse().unwrap()));
        assert!(!is_lan_ip("8.8.8.8".parse().unwrap()));
        assert!(!is_lan_ip("1.1.1.1".parse().unwrap()));
    }

    #[test]
    fn constant_time_compare_works() {
        assert!(constant_time_eq("abc123", "abc123"));
        assert!(!constant_time_eq("abc123", "abc124"));
        assert!(!constant_time_eq("abc", "abcd"));
    }

    #[test]
    fn qr_svg_generates_valid_svg() {
        let svg = render_qr_svg("http://192.168.1.5:8080/?t=deadbeef").unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.contains("</svg>"));
    }

    #[test]
    fn aes_256_gcm_roundtrip_and_tamper_detection() {
        let key = [7u8; 32];
        let iv = [3u8; 12];
        let pt = b"Kiro Drop E2EE payload";
        let mut ct = aes_encrypt(&key, &iv, pt).unwrap();
        assert_ne!(ct.as_slice(), pt);
        let dec = aes_decrypt(&key, &iv, &ct).unwrap();
        assert_eq!(dec, pt);
        // Flipping one byte must fail authentication.
        ct[0] ^= 0x01;
        assert!(aes_decrypt(&key, &iv, &ct).is_err());
    }

    #[test]
    fn remote_action_allowlist_blocks_power_commands() {
        for ok in [
            "media_play_pause",
            "media_next",
            "media_prev",
            "vol_up",
            "vol_down",
            "vol_set",
            "vol_mute",
            "bright_up",
            "bright_down",
            "bright_set",
            "slide_prev",
            "slide_next",
            "slide_space",
            "slide_esc",
            "keep_awake_toggle",
        ] {
            assert_eq!(parse_remote_action(ok), Ok(ok));
        }
        for bad in [
            "shutdown",
            "restart",
            "sleep",
            "hibernate",
            "lock",
            "logoff",
            "quit",
            "exec",
            "",
        ] {
            assert_eq!(parse_remote_action(bad), Err("action_not_allowed"));
        }
    }

    #[test]
    fn remote_rate_limiter_caps_burst() {
        let mut lim = RemoteRateLimiter::default();
        let now = Instant::now();
        for _ in 0..REMOTE_RATE_LIMIT {
            assert!(lim.allow(now));
        }
        assert!(!lim.allow(now));
    }

    #[test]
    fn single_use_pair_key_cannot_be_reused() {
        let mut slot = Some("secret-once-123".to_string());
        assert_eq!(consume_pair_key(&mut slot, "wrong"), Err("invalid_pair_key"));
        assert!(slot.is_some());
        assert_eq!(consume_pair_key(&mut slot, "secret-once-123"), Ok(()));
        assert!(slot.is_none());
        assert_eq!(consume_pair_key(&mut slot, "secret-once-123"), Err("pair_key_used"));
    }

    #[test]
    fn same_origin_filter_blocks_cross_origin() {
        assert!(is_same_origin_allowed("", "192.168.1.5:51234"));
        assert!(is_same_origin_allowed("http://192.168.1.5:51234", "192.168.1.5:51234"));
        assert!(is_same_origin_allowed("HTTP://192.168.1.5:51234", "192.168.1.5:51234"));
        assert!(!is_same_origin_allowed("https://evil.example", "192.168.1.5:51234"));
        assert!(!is_same_origin_allowed("http://192.168.1.5:9999", "192.168.1.5:51234"));
        assert!(!is_same_origin_allowed("null", "192.168.1.5:51234"));
    }

    #[test]
    fn content_disposition_supports_turkish_utf8_and_sanitizes_quotes() {
        let disp = format_content_disposition("Ekran Görüntüsü \"2026\";test.png");
        assert!(disp.starts_with("attachment; filename=\""));
        assert!(disp.contains("filename*=UTF-8''"));
        assert!(disp.contains("Ekran%20G%C3%B6r%C3%BCnt%C3%BCs%C3%BC"));
        let quoted_part = disp.split("filename=\"").nth(1).unwrap().split('"').next().unwrap();
        assert!(quoted_part.is_ascii());
        assert!(!quoted_part.contains(';'));
    }

    #[test]
    fn parse_single_range_handles_standard_and_invalid_ranges() {
        assert_eq!(parse_single_range("bytes=0-1023", 4096), Some((0, 1023)));
        assert_eq!(parse_single_range("bytes=100-", 500), Some((100, 499)));
        assert_eq!(parse_single_range("bytes=-50", 500), Some((450, 499)));
        assert_eq!(parse_single_range("bytes=-9999", 500), Some((0, 499)));
        assert_eq!(parse_single_range("bytes=500-600", 500), None);
        assert_eq!(parse_single_range("bytes=200-100", 500), None);
        assert_eq!(parse_single_range("bytes=0-10,20-30", 500), None);
        assert_eq!(parse_single_range("items=0-10", 500), None);
    }

    #[test]
    fn download_tickets_enforce_file_id_and_ip() {
        let tickets: DownloadTicketMap = Arc::new(Mutex::new(HashMap::new()));
        let ip1: IpAddr = "192.168.1.10".parse().unwrap();
        let ip2: IpAddr = "192.168.1.11".parse().unwrap();
        #[cfg(any(kiro_windows, unix))]
        let t1 = issue_download_ticket(&tickets, "f1", ip1).unwrap();
        #[cfg(all(not(kiro_windows), not(unix)))]
        let t1 = {
            // KIRO_FORCE_UNIX=1 on Windows has no /dev/urandom, so seed the map directly.
            let seed = "00112233445566778899aabbccddeeff".to_string();
            tickets
                .lock()
                .unwrap()
                .insert(seed.clone(), ("f1".to_string(), ip1, Instant::now() + LAN_DL_TICKET_TTL));
            seed
        };
        let t1_reused = issue_download_ticket(&tickets, "f1", ip1).unwrap();
        assert_eq!(t1, t1_reused);
        assert!(verify_download_ticket(&tickets, &t1, "f1", ip1));
        assert!(!verify_download_ticket(&tickets, &t1, "f2", ip1));
        assert!(!verify_download_ticket(&tickets, &t1, "f1", ip2));
        assert!(!verify_download_ticket(&tickets, "wrong", "f1", ip1));
    }

    #[test]
    fn blocking_transfer_roundtrip_on_nonblocking_listener() {
        // Mirrors start_lan_inner: non-blocking TcpListener where Windows Winsock2
        // makes accepted TcpStreams non-blocking unless set_nonblocking(false) is called.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let addr = listener.local_addr().unwrap();

        let payload_len = 2 * 1024 * 1024;
        let payload: Vec<u8> = (0..payload_len).map(|i| (i % 251) as u8).collect();
        let payload_for_srv = payload.clone();

        let srv = std::thread::spawn(move || {
            let mut accepted = loop {
                match listener.accept() {
                    Ok((s, _)) => break s,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    Err(e) => panic!("accept failed: {e}"),
                }
            };
            accepted.set_nonblocking(false).unwrap();
            let _ = accepted.set_nodelay(true);
            let mut req = [0u8; 256];
            let _ = read_blocking(&mut accepted, &mut req).unwrap();
            let disp = format_content_disposition("Ekran Görüntüsü 2026.bin");
            let hdr = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nContent-Disposition: {disp}\r\nConnection: close\r\n\r\n",
                payload_for_srv.len()
            );
            write_all_blocking(&mut accepted, hdr.as_bytes()).unwrap();
            write_all_blocking(&mut accepted, &payload_for_srv).unwrap();
            accepted.flush().unwrap();
            let _ = accepted.shutdown(Shutdown::Write);
        });

        let mut client = TcpStream::connect(addr).unwrap();
        client
            .write_all(b"GET /api/file/f1 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .unwrap();
        let mut resp = Vec::new();
        client.read_to_end(&mut resp).unwrap();
        srv.join().unwrap();

        let hdr_end = find_header_end(&resp).unwrap();
        let hdr_str = String::from_utf8_lossy(&resp[..hdr_end]);
        assert!(hdr_str.starts_with("HTTP/1.1 200 OK"));
        assert!(hdr_str.contains("filename*=UTF-8''"));
        let body = &resp[hdr_end + 4..];
        assert_eq!(body.len(), payload.len());
        assert_eq!(body, payload.as_slice());
    }
}
