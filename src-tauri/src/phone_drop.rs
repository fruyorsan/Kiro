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
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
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
const LAN_MAX_CONNS: usize = 12;
const LAN_MAX_CONNS_PER_IP: usize = 4;
const LAN_MAX_HEAD: usize = 16 * 1024;
const LAN_HEAD_DEADLINE: Duration = Duration::from_secs(5);
const LAN_MAX_UPLOAD_BYTES: u64 = 512 * 1024 * 1024; // 512 MB
const LAN_MAX_SESSION_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GB total per session
const LAN_MAX_SESSION_FILES: usize = 200;
const LAN_MAX_TEXT_BYTES: usize = 32 * 1024;
const LAN_AUTH_FAIL_LIMIT: u32 = 10;
const LAN_AUTH_FAIL_WINDOW: Duration = Duration::from_secs(60);
const CLOUD_MAX_FILE_BYTES: u64 = 15 * 1024 * 1024; // 15 MB
const CLOUD_MAX_CLIP_BYTES: usize = 60 * 1024; // 60 KB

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
pub struct LanSessionInfo {
    pub active: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
    pub qr_svg: String,
    pub phone_connected: bool,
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
    pub recent: Vec<DropReceivedItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneDropSnapshot {
    pub lan: Option<LanSessionInfo>,
    pub cloud: Option<CloudSessionInfo>,
    pub downloads_dir: String,
}

struct LanSession {
    url: String,
    lan_ip: String,
    port: u16,
    qr_svg: String,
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
    // interface would reach the internet.
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("1.1.1.1:80").is_ok() {
            if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                if !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
                    return *addr.ip();
                }
            }
        }
    }
    // Fallback: try RFC1918 router probes (works on offline LAN/hotspot).
    for probe in ["192.168.1.1:80", "192.168.0.1:80", "10.0.0.1:80", "172.20.10.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                    if !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
                        return *addr.ip();
                    }
                }
            }
        }
    }
    Ipv4Addr::LOCALHOST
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
    LanSessionInfo {
        active: true,
        url: session.url.clone(),
        lan_ip: session.lan_ip.clone(),
        port: session.port,
        qr_svg: session.qr_svg.clone(),
        phone_connected: session.phone_connected.load(Ordering::Relaxed),
        shared_files: session
            .shared_files
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default(),
        recent: session.recent.lock().map(|g| g.clone()).unwrap_or_default(),
    }
}

fn cloud_info_from(session: &CloudSession) -> CloudSessionInfo {
    CloudSessionInfo {
        active: true,
        room_id: session.room_id.clone(),
        share_url: session.share_url.clone(),
        qr_svg: session.qr_svg.clone(),
        expires_at: session.expires_at,
        live_clipboard: CLOUD_LIVE_CLIPBOARD.load(Ordering::Relaxed),
        recent: session.recent.lock().map(|g| g.clone()).unwrap_or_default(),
    }
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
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
<title>Kiro Drop · Wi-Fi</title>
<style>
  :root {
    --bg: #07090f; --card: rgba(20, 24, 34, 0.85); --line: rgba(255,255,255,0.1);
    --text: #f8fafc; --muted: rgba(226,232,240,0.62); --accent: #38bdf8; --ok: #34d399; --err: #f87171;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0; min-height: 100dvh; color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
    background: radial-gradient(600px 340px at 50% -10%, rgba(56,189,248,0.18), transparent 65%), var(--bg);
    padding: 18px 14px 36px;
  }
  .wrap { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 14px; border-radius: 18px; background: var(--card); border: 1px solid var(--line);
  }
  .brand strong { font-size: 16px; display: block; }
  .brand span { font-size: 11px; color: var(--muted); }
  .badge { font-size: 11px; font-weight: 600; color: var(--accent); background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.3); padding: 5px 9px; border-radius: 999px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  h2 { margin: 0; font-size: 13px; font-weight: 700; }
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
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="brand"><strong>Kiro Drop</strong><span id="subHead">Yerel Wi-Fi Aktarım</span></div>
    <span class="badge">Wi-Fi · Ücretsiz</span>
  </div>
  <div id="status" class="status"></div>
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
<script>
(() => {
  const isTr = (navigator.language || "en").toLowerCase().startsWith("tr");
  const T = isTr ? {
    sub: "Yerel Wi-Fi · Aynı ağda anında", upTitle: "Bilgisayara Gönder", upLabel: "Fotoğraf veya Dosya Seç",
    txtTitle: "Hızlı Metin / Link", txtPh: "Metin veya link yapıştır...", txtBtn: "Bilgisayara Gönder",
    dlTitle: "Bilgisayardan Gelenler", dl: "İndir", copy: "Kopyala", copied: "Kopyalandı",
    noFiles: "Bilgisayarda henüz dosya paylaşılmadı.", noTexts: "Henüz metin paylaşılmadı.",
    sentFile: "Bilgisayara kaydedildi: Downloads/Kiro Drop", sentTxt: "Metin bilgisayara gönderildi.",
    uploading: "Gönderiliyor", err: "Aktarım başarısız."
  } : {
    sub: "Local Wi-Fi · Instant on same network", upTitle: "Send to PC", upLabel: "Pick Photos or Files",
    txtTitle: "Quick Text / Link", txtPh: "Paste text or link...", txtBtn: "Send to PC",
    dlTitle: "From PC", dl: "Download", copy: "Copy", copied: "Copied",
    noFiles: "No files shared from PC yet.", noTexts: "No text shared yet.",
    sentFile: "Saved to PC: Downloads/Kiro Drop", sentTxt: "Sent to PC.",
    uploading: "Uploading", err: "Transfer failed."
  };
  const $ = (id) => document.getElementById(id);
  $("subHead").textContent = T.sub; $("upTitle").textContent = T.upTitle; $("upLabel").textContent = T.upLabel;
  $("txtTitle").textContent = T.txtTitle; $("txtIn").placeholder = T.txtPh; $("txtBtn").textContent = T.txtBtn;
  $("dlTitle").textContent = T.dlTitle;

  const hashTok = new URLSearchParams((location.hash || "").replace(/^#/, "")).get("t");
  const queryTok = new URLSearchParams(location.search).get("t");
  const token = hashTok || queryTok || "";
  try {
    if (hashTok || queryTok) history.replaceState(null, "", location.pathname);
  } catch {}
  function setStatus(msg, ok) {
    const s = $("status"); s.textContent = msg; s.className = "status " + (ok ? "ok" : "err");
  }
  function fmt(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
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
        else setStatus(T.err, false);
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
      else setStatus(T.err, false);
    } catch { setStatus(T.err, false); }
  };
  async function downloadFile(f) {
    try {
      const res = await fetch("/api/file/" + encodeURIComponent(f.id), {
        headers: { "X-Drop-Token": token }
      });
      if (!res.ok) { setStatus(T.err, false); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { setStatus(T.err, false); }
  }
  async function refresh() {
    if (document.hidden) return;
    try {
      const res = await fetch("/api/state", { headers: { "X-Drop-Token": token } });
      if (!res.ok) return;
      const data = await res.json();
      const fl = $("fileList"); fl.textContent = "";
      if (!data.files || data.files.length === 0) {
        const d = document.createElement("div"); d.className = "empty"; d.textContent = T.noFiles; fl.appendChild(d);
      } else {
        for (const f of data.files) {
          const row = document.createElement("div"); row.className = "item";
          const info = document.createElement("div"); info.className = "info";
          const t = document.createElement("div"); t.className = "title"; t.textContent = f.name;
          const s = document.createElement("div"); s.className = "sub"; s.textContent = fmt(f.size || 0);
          info.appendChild(t); info.appendChild(s);
          const b = document.createElement("button"); b.type = "button"; b.className = "dl"; b.textContent = T.dl;
          b.onclick = () => downloadFile(f);
          row.appendChild(info); row.appendChild(b); fl.appendChild(row);
        }
      }
      const tl = $("txtList"); tl.textContent = "";
      if (!data.texts || data.texts.length === 0) {
        const d = document.createElement("div"); d.className = "empty"; d.textContent = T.noTexts; tl.appendChild(d);
      } else {
        for (const tx of data.texts) {
          const row = document.createElement("div"); row.className = "item";
          const info = document.createElement("div"); info.className = "info";
          const body = document.createElement("div"); body.className = "txt"; body.textContent = tx.text;
          info.appendChild(body);
          const b = document.createElement("button"); b.type = "button"; b.textContent = T.copy;
          b.onclick = async () => { try { await navigator.clipboard.writeText(tx.text); } catch {} b.textContent = T.copied; setTimeout(() => b.textContent = T.copy, 1200); };
          row.appendChild(info); row.appendChild(b); tl.appendChild(row);
        }
      }
    } catch {}
  }
  refresh();
  setInterval(refresh, 2500);
})();
</script>
</body>
</html>"#;

// ---------------------------------------------------------------------------
// LAN HTTP Server Handler
// ---------------------------------------------------------------------------

struct LanConnCtx {
    app: AppHandle,
    token: String,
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
        match stream.read(&mut chunk) {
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

    // Serve the static shell without requiring the token so `#t=<token>` never
    // leaves the browser in plaintext HTTP request lines. All /api/* routes
    // strictly require the token.
    if method == "GET" && path == "/" {
        write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", LAN_WEB_HTML.as_bytes());
        return;
    }

    let mut header_token = String::new();
    let mut content_length: u64 = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            match k.trim().to_ascii_lowercase().as_str() {
                "x-drop-token" => header_token = v.trim().to_string(),
                "content-length" => content_length = v.trim().parse().unwrap_or(0),
                _ => {}
            }
        }
    }

    let provided_token = if !header_token.is_empty() {
        header_token.as_str()
    } else {
        query.get("t").map(String::as_str).unwrap_or("")
    };
    if !constant_time_eq(provided_token, &ctx.token) {
        let _ = check_and_record_auth_fail(&ctx.auth_failures, peer_ip, true);
        write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", b"Invalid token");
        return;
    }
    check_and_record_auth_fail(&ctx.auth_failures, peer_ip, false);

    if let Ok(mut last) = ctx.last_activity.lock() {
        *last = Instant::now();
    }

    if method == "GET"
        && (path == "/" || path == "/api/state")
        && !ctx.phone_connected.swap(true, Ordering::Relaxed)
    {
        let _ = ctx.app.emit("phone-drop-connected", true);
    }

    if method == "GET" && path == "/" {
        write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", LAN_WEB_HTML.as_bytes());
        return;
    }

    if method == "GET" && path == "/api/state" {
        let files: Vec<serde_json::Value> = ctx
            .shared_files
            .lock()
            .map(|g| {
                g.iter()
                    .map(|f| serde_json::json!({ "id": f.id, "name": f.name, "size": f.size }))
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
        write_http_json(&mut stream, "200 OK", &serde_json::json!({ "files": files, "texts": texts }));
        return;
    }

    if method == "GET" && path.starts_with("/api/file/") {
        let id = &path["/api/file/".len()..];
        let entry = ctx
            .shared_files
            .lock()
            .ok()
            .and_then(|g| g.iter().find(|f| f.id == id).cloned());
        let Some(shared) = entry else {
            write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not found");
            return;
        };
        let Ok(mut file) = File::open(&shared.path) else {
            write_http_response(&mut stream, "404 Not Found", "text/plain", b"Missing file");
            return;
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let safe_disp = sanitize_upload_filename(&shared.name).replace('"', "");
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {len}\r\nContent-Disposition: attachment; filename=\"{safe_disp}\"\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(header.as_bytes()).is_err() {
            return;
        }
        let mut copy_buf = [0u8; 64 * 1024];
        loop {
            match file.read(&mut copy_buf) {
                Ok(0) => break,
                Ok(n) => {
                    if stream.write_all(&copy_buf[..n]).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        return;
    }

    if method == "POST" && path == "/api/upload" {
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
        while remaining > 0 {
            let to_read = (remaining as usize).min(chunk.len());
            match stream.read(&mut chunk[..to_read]) {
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
            match stream.read(&mut chunk[..need]) {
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
    let token = hex_encode(&random_bytes::<16>()?);
    let url = format!("http://{lan_ip}:{port}/#t={token}");
    let qr_svg = render_qr_svg(&url)?;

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
        token,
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
        for raw in paths {
            let p = Path::new(&raw);
            if !p.is_file() {
                continue;
            }
            if list.iter().any(|existing| existing.path == raw) {
                continue;
            }
            let size = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "file".to_string());
            let id = format!("f{}", NEXT_ITEM_ID.fetch_add(1, Ordering::Relaxed));
            list.push(DropSharedFile { id, name, path: raw, size });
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

// ---------------------------------------------------------------------------
// Lifetime Cloud E2EE Drop + Live Universal Clipboard (Server-Gated!)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRoomReply {
    room_id: String,
    room_token: String,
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

fn spawn_cloud_poller(
    room_id: String,
    room_token: String,
    aes_key: [u8; 32],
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
        while !stop.load(Ordering::Relaxed) && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            let sleep_ms = if crate::power_mode::battery_lite() { 4500 } else { 2500 };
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
                if item.kind == "clip" {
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

    let aes_key = random_bytes::<32>()?;
    let key_b64 = URL_SAFE_NO_PAD.encode(aes_key);
    let share_url = format!(
        "{}{}?t={}#k={}",
        share_base, created.room_id, created.room_token, key_b64
    );
    let qr_svg = render_qr_svg(&share_url)?;

    let stop = Arc::new(AtomicBool::new(false));
    let recent = Arc::new(Mutex::new(Vec::new()));
    let seen_ids = Arc::new(Mutex::new(HashSet::new()));

    let session = CloudSession {
        room_id: created.room_id.clone(),
        room_token: created.room_token.clone(),
        aes_key,
        share_url,
        qr_svg,
        expires_at: created.expires_at,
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
        created.room_token,
        aes_key,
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
            if !meta.is_file() || meta.len() == 0 || meta.len() > CLOUD_MAX_FILE_BYTES {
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
        upload_cloud_item(
            &room_id,
            &room_token,
            &aes_key,
            "file",
            serde_json::json!({ "name": name, "size": bytes.len() }),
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
}
