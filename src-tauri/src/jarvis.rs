//! Kiro J.A.R.V.I.S. — Zero-idle native backend.
//!
//! Design goals:
//!   1. Zero background threads, timers, or audio streams while Jarvis is closed.
//!   2. WASAPI capture thread spawns ONLY on `jarvis_mic_start` and exits/drops
//!      COM interfaces immediately on stop, cancel, VAD silence, or 20s cap.
//!   3. All quota/license gating lives on `kiro-packs-worker` using HMAC-signed
//!      short-lived tokens + hardware-bound SHA-256 device hash (zero PII).
//!   4. Open-source client forks cannot unlock Lifetime or bypass the daily
//!      1-hour trial cap by editing frontend code.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::phone_drop::DROP_WORKER_BASE;

const TARGET_SAMPLE_RATE: u32 = 16_000;
const MAX_RECORD_SECS: u64 = 20;
const MIN_WAV_BYTES: usize = 3_200;
const VAD_THRESHOLD: f32 = 0.011;
const VAD_SILENCE_STOP: Duration = Duration::from_millis(780);
const VAD_SILENCE_STOP_BRIEF: Duration = Duration::from_millis(1100);
const TOKEN_REFRESH_MARGIN_SECS: u64 = 60;

const WHISPER_BIN_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
const WHISPER_MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin";
const WHISPER_MODEL_FILE: &str = "ggml-small-q5_1.bin";
const WHISPER_OLD_MODEL_FILE: &str = "ggml-base-q5_1.bin";
const WHISPER_BILINGUAL_PROMPT: &str = "Jarvis, kamera uygulamasına gir, Spotify aç, YouTube, Discord, Chrome, WhatsApp, hesap makinesi, ekran görüntüsü, sesi yüzde 50 yap, parlaklığı kıs, müziği durdur, sonraki şarkı, sistem durumu, masaüstünü göster, tam ekran şarkı sözleri. Hey Jarvis, open camera, launch Spotify, set volume 50, next track, system status, show desktop.";

static STT_SETUP_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

static JARVIS_HTTP: OnceLock<reqwest::Client> = OnceLock::new();
static JARVIS_STATE: OnceLock<Mutex<JarvisRuntime>> = OnceLock::new();

const TTS_CACHE_MAX: usize = 10;

#[derive(Default)]
struct JarvisRuntime {
    token: Option<String>,
    token_obtained_at: Option<Instant>,
    tier: String,
    recorder: Option<MicRecorderHandle>,
    tts_cache: VecDeque<(String, JarvisTtsAudio)>,
}

fn is_notch_label(label: &str) -> bool {
    label == "main" || label.starts_with("notch-")
}

fn emit_to_notch<S: Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    for (label, _) in app.webview_windows() {
        if is_notch_label(&label) {
            let _ = app.emit_to(&label, event, payload.clone());
        }
    }
}

struct MicRecorderHandle {
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<Result<Vec<u8>, String>>>,
}

impl MicRecorderHandle {
    fn cancel(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(j) = self.join.take() {
            let _ = j.join();
        }
    }

    fn finish(&mut self) -> Result<Vec<u8>, String> {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(j) = self.join.take() {
            j.join().map_err(|_| "mic_thread_panicked".to_string())?
        } else {
            Err("mic_not_recording".to_string())
        }
    }
}

fn runtime() -> &'static Mutex<JarvisRuntime> {
    JARVIS_STATE.get_or_init(|| Mutex::new(JarvisRuntime::default()))
}

fn http_client() -> Result<&'static reqwest::Client, String> {
    if let Some(c) = JARVIS_HTTP.get() {
        return Ok(c);
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("http_client_error: {e}"))?;
    let _ = JARVIS_HTTP.set(client);
    JARVIS_HTTP
        .get()
        .ok_or_else(|| "http_client_error".to_string())
}

// ---------------------------------------------------------------------------
// Public DTOs (camelCase for frontend)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisQuota {
    pub tier: String,
    #[serde(default)]
    pub unlimited: bool,
    #[serde(default)]
    pub used_sec: u64,
    #[serde(default)]
    pub limit_sec: Option<u64>,
    #[serde(default)]
    pub remaining_sec: Option<u64>,
    #[serde(default)]
    pub reset_at: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisSessionInfo {
    pub tier: String,
    pub unlimited: bool,
    pub used_sec: u64,
    pub limit_sec: Option<u64>,
    pub remaining_sec: Option<u64>,
    pub reset_at: Option<String>,
    pub expired: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisHistoryItem {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisTranscribeReply {
    pub text: String,
    pub language: String,
    pub quota: Option<JarvisQuota>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisTurnReply {
    pub reply: String,
    pub speak: String,
    pub actions: Vec<serde_json::Value>,
    pub source: String,
    pub ai_busy: bool,
    pub quota: Option<JarvisQuota>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarvisTtsAudio {
    pub mime: String,
    pub data_b64: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerSessionReply {
    #[serde(default)]
    token: Option<String>,
    #[serde(default)]
    tier: String,
    #[serde(default)]
    unlimited: bool,
    #[serde(default)]
    used_sec: u64,
    #[serde(default)]
    limit_sec: Option<u64>,
    #[serde(default)]
    remaining_sec: Option<u64>,
    #[serde(default)]
    reset_at: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerTranscribeReply {
    #[serde(default)]
    text: String,
    #[serde(default)]
    language: String,
    #[serde(default)]
    quota: Option<JarvisQuota>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerTurnReply {
    #[serde(default)]
    reply: String,
    #[serde(default)]
    speak: String,
    #[serde(default)]
    actions: Vec<serde_json::Value>,
    #[serde(default)]
    source: String,
    #[serde(default)]
    ai_busy: bool,
    #[serde(default)]
    quota: Option<JarvisQuota>,
}

// ---------------------------------------------------------------------------
// Minimal Pure-Rust FIPS 180-4 SHA-256 (zero extra Cargo deps)
// ---------------------------------------------------------------------------

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256_hex(data: &[u8]) -> String {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 64];
    for chunk in msg.chunks_exact(64) {
        for (i, word) in chunk.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(SHA256_K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = String::with_capacity(64);
    for word in h {
        for byte in word.to_be_bytes() {
            out.push_str(&format!("{byte:02x}"));
        }
    }
    out
}

#[cfg(kiro_windows)]
fn read_machine_guid() -> String {
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
        REG_VALUE_TYPE,
    };
    unsafe {
        let mut hkey = HKEY::default();
        let subkey = windows::core::w!("SOFTWARE\\Microsoft\\Cryptography");
        if RegOpenKeyExW(HKEY_LOCAL_MACHINE, subkey, Some(0), KEY_READ, &mut hkey).is_err() {
            return String::new();
        }
        let mut buf = [0u16; 128];
        let mut size = (buf.len() * 2) as u32;
        let mut kind = REG_VALUE_TYPE::default();
        let res = RegQueryValueExW(
            hkey,
            windows::core::w!("MachineGuid"),
            None,
            Some(&mut kind),
            Some(buf.as_mut_ptr() as *mut u8),
            Some(&mut size),
        );
        let _ = RegCloseKey(hkey);
        if res.is_err() || size < 2 {
            return String::new();
        }
        let len_u16 = (size as usize / 2).min(buf.len());
        let slice = &buf[..len_u16];
        let trimmed = slice.iter().position(|&c| c == 0).map_or(slice, |i| &slice[..i]);
        String::from_utf16_lossy(trimmed)
    }
}

#[cfg(not(kiro_windows))]
fn read_machine_guid() -> String {
    std::fs::read_to_string("/etc/machine-id")
        .or_else(|_| std::fs::read_to_string("/var/lib/dbus/machine-id"))
        .unwrap_or_default()
        .trim()
        .to_string()
}

/// Deterministic hardware-bound SHA-256 fingerprint (64 hex chars, zero PII).
fn device_fingerprint_hash() -> String {
    let guid = read_machine_guid();
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let seed = format!("kiro-jarvis-v1|{guid}|{host}");
    sha256_hex(seed.as_bytes())
}

// ---------------------------------------------------------------------------
// Audio Helpers (Mono mixdown, linear resample to 16kHz, RIFF PCM WAV)
// ---------------------------------------------------------------------------

fn normalize_pcm_peak(samples: &mut [f32]) {
    let mut peak = 0.0f32;
    for &s in samples.iter() {
        let a = s.abs();
        if a > peak {
            peak = a;
        }
    }
    // Gentle auto-gain for quiet laptop mic arrays without amplifying pure silence noise floor.
    if peak > 0.008 && peak < 0.75 {
        let gain = (0.82 / peak).min(8.0);
        for s in samples.iter_mut() {
            *s = (*s * gain).clamp(-1.0, 1.0);
        }
    }
}

fn highpass_dc_filter(samples: &mut [f32], sample_rate: u32) {
    if samples.len() < 2 || sample_rate == 0 {
        return;
    }
    let dt = 1.0 / sample_rate as f32;
    let rc = 1.0 / (2.0 * std::f32::consts::PI * 80.0);
    let alpha = rc / (rc + dt);
    let mut prev_x = samples[0];
    let mut prev_y = 0.0f32;
    samples[0] = 0.0;
    for s in samples.iter_mut().skip(1) {
        let x = *s;
        let y = alpha * (prev_y + x - prev_x);
        *s = y;
        prev_x = x;
        prev_y = y;
    }
}

fn trim_silence_margins(samples: &[f32], sample_rate: u32) -> &[f32] {
    if samples.is_empty() || sample_rate == 0 {
        return samples;
    }
    let frame = ((sample_rate as usize) / 50).max(1); // 20 ms
    let threshold = 0.008f32;
    let mut first_active: Option<usize> = None;
    let mut last_active: usize = 0;

    let mut pos = 0usize;
    while pos < samples.len() {
        let end = (pos + frame).min(samples.len());
        let mut energy = 0.0f32;
        for &s in &samples[pos..end] {
            energy += s * s;
        }
        let rms = (energy / (end - pos) as f32).sqrt();
        if rms >= threshold {
            if first_active.is_none() {
                first_active = Some(pos);
            }
            last_active = end;
        }
        pos = end;
    }

    let Some(first) = first_active else {
        return samples;
    };
    let pre_roll = (sample_rate as usize * 220) / 1000;
    let post_roll = (sample_rate as usize * 260) / 1000;
    let start = first.saturating_sub(pre_roll);
    let end = (last_active + post_roll).min(samples.len());
    if start < end {
        &samples[start..end]
    } else {
        samples
    }
}

fn resample_antialiased_to_16k(mono_samples: &[f32], src_rate: u32) -> Vec<i16> {
    if mono_samples.is_empty() || src_rate == 0 {
        return Vec::new();
    }
    if src_rate == TARGET_SAMPLE_RATE {
        return mono_samples
            .iter()
            .map(|&s| (s.clamp(-1.0, 1.0) * 32767.0) as i16)
            .collect();
    }
    let ratio = src_rate as f64 / TARGET_SAMPLE_RATE as f64;
    let out_len = ((mono_samples.len() as f64) / ratio).floor() as usize;
    let mut out = Vec::with_capacity(out_len);
    if src_rate > TARGET_SAMPLE_RATE {
        // Box anti-aliasing downsampler to prevent high-frequency foldover distortion.
        for i in 0..out_len {
            let start = (i as f64 * ratio).floor() as usize;
            let end = (((i + 1) as f64 * ratio).ceil() as usize)
                .max(start + 1)
                .min(mono_samples.len());
            let mut sum = 0.0f32;
            let count = end - start;
            for &s in &mono_samples[start..end] {
                sum += s;
            }
            let val = if count > 0 { sum / count as f32 } else { 0.0 };
            out.push((val.clamp(-1.0, 1.0) * 32767.0) as i16);
        }
    } else {
        for i in 0..out_len {
            let src_pos = i as f64 * ratio;
            let idx = src_pos.floor() as usize;
            let frac = (src_pos - idx as f64) as f32;
            let s0 = mono_samples[idx.min(mono_samples.len() - 1)];
            let s1 = mono_samples[(idx + 1).min(mono_samples.len() - 1)];
            let val = s0 + (s1 - s0) * frac;
            out.push((val.clamp(-1.0, 1.0) * 32767.0) as i16);
        }
    }
    out
}

#[cfg(test)]
fn mix_and_resample_to_16k(
    mono_samples: &[f32],
    src_rate: u32,
) -> Vec<i16> {
    resample_antialiased_to_16k(mono_samples, src_rate)
}

fn encode_wav_i16_mono(samples: &[i16], sample_rate: u32) -> Vec<u8> {
    let data_bytes = (samples.len() * 2) as u32;
    let mut buf = Vec::with_capacity(44 + data_bytes as usize);
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&(36u32.saturating_add(data_bytes)).to_le_bytes());
    buf.extend_from_slice(b"WAVE");
    buf.extend_from_slice(b"fmt ");
    buf.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    buf.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    buf.extend_from_slice(&1u16.to_le_bytes()); // mono
    buf.extend_from_slice(&sample_rate.to_le_bytes());
    buf.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // byte rate
    buf.extend_from_slice(&2u16.to_le_bytes()); // block align
    buf.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_bytes.to_le_bytes());
    for &s in samples {
        buf.extend_from_slice(&s.to_le_bytes());
    }
    buf
}

// ---------------------------------------------------------------------------
// On-demand WASAPI Microphone Capture (Windows)
// ---------------------------------------------------------------------------

#[cfg(kiro_windows)]
fn run_wasapi_mic_capture(app: AppHandle, stop: Arc<AtomicBool>) -> Result<Vec<u8>, String> {
        use windows::Win32::Media::Audio::{
            eCapture, eCommunications, eConsole, IAudioCaptureClient, IAudioClient, IMMDevice,
            IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
            AUDCLNT_SHAREMODE_SHARED, WAVEFORMATEX,
        };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    unsafe {
        let co_hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let should_uninit = co_hr.is_ok();
        struct CoGuard(bool);
        impl Drop for CoGuard {
            fn drop(&mut self) {
                if self.0 {
                    unsafe { CoUninitialize() };
                }
            }
        }
        let _co_guard = CoGuard(should_uninit);

        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("mic_enum_failed: {e}"))?;
        let device: IMMDevice = enumerator
            .GetDefaultAudioEndpoint(eCapture, eConsole)
            .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eCommunications))
            .map_err(|e| format!("mic_missing: {e}"))?;
        let audio_client: IAudioClient = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("mic_activate_failed: {e}"))?;

        let format_ptr = audio_client
            .GetMixFormat()
            .map_err(|e| format!("mic_format_failed: {e}"))?;
        struct FmtGuard(*mut WAVEFORMATEX);
        impl Drop for FmtGuard {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe { CoTaskMemFree(Some(self.0 as *const _)) };
                }
            }
        }
        let _fmt_guard = FmtGuard(format_ptr);

        let channels = (*format_ptr).nChannels as usize;
        let sample_rate = (*format_ptr).nSamplesPerSec;
        let bits = (*format_ptr).wBitsPerSample;
        let bytes_per_sample = (bits / 8) as usize;
        let format_tag = (*format_ptr).wFormatTag;
        let cb_size = (*format_ptr).cbSize;
        const IEEE_FLOAT_SUBTYPE: [u8; 16] = [
            0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00,
            0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
        ];
        let is_float = bytes_per_sample == 4
            && (format_tag == 3
                || (format_tag == 0xFFFE
                    && cb_size >= 22
                    && std::slice::from_raw_parts((format_ptr as *const u8).add(24), 16)
                        == IEEE_FLOAT_SUBTYPE));

        if channels == 0 || sample_rate == 0 || !(bytes_per_sample == 2 || bytes_per_sample == 4) {
            return Err("mic_unsupported_format".to_string());
        }

        // 1s buffer duration in 100-ns units
        audio_client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                0,
                10_000_000,
                0,
                format_ptr,
                Some(std::ptr::null()),
            )
            .map_err(|e| format!("mic_init_failed: {e}"))?;
        drop(_fmt_guard);

        let capture_client: IAudioCaptureClient = audio_client
            .GetService()
            .map_err(|e| format!("mic_service_failed: {e}"))?;
        audio_client
            .Start()
            .map_err(|e| format!("mic_start_failed: {e}"))?;

        let started_at = Instant::now();
        let mut last_emit = Instant::now() - Duration::from_millis(120);
        let mut last_level = -1.0f32;
        let mut heard_speech = false;
        let mut voiced_samples: usize = 0;
        let mut silence_since: Option<Instant> = None;
        let mut mono_f32: Vec<f32> = Vec::with_capacity(sample_rate as usize * 6);
        let frame_bytes = channels * bytes_per_sample;
        let max_mono_samples = sample_rate as usize * (MAX_RECORD_SECS as usize + 1);
        let mut noise_sum = 0.0f32;
        let mut noise_chunks = 0u32;
        let mut vad_threshold = VAD_THRESHOLD;

        while !stop.load(Ordering::Relaxed) && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            if started_at.elapsed() >= Duration::from_secs(MAX_RECORD_SECS) {
                stop.store(true, Ordering::Relaxed);
                emit_to_notch(&app, "jarvis-mic-autostop", ());
                break;
            }
            std::thread::sleep(Duration::from_millis(25));

            let mut chunk_energy = 0.0f32;
            let mut chunk_count = 0usize;

            while let Ok(pkt_frames) = capture_client.GetNextPacketSize() {
                if pkt_frames == 0 {
                    break;
                }
                let mut data_ptr: *mut u8 = std::ptr::null_mut();
                let mut num_frames = 0u32;
                let mut flags = 0u32;
                if capture_client
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }
                let is_silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                if num_frames > 0 && mono_f32.len() < max_mono_samples {
                    if is_silent || data_ptr.is_null() {
                        let take = (num_frames as usize).min(max_mono_samples - mono_f32.len());
                        mono_f32.resize(mono_f32.len() + take, 0.0);
                        chunk_count += take;
                    } else {
                        let byte_len = num_frames as usize * frame_bytes;
                        let slice = std::slice::from_raw_parts(data_ptr, byte_len);
                        for f in 0..num_frames as usize {
                            if mono_f32.len() >= max_mono_samples {
                                break;
                            }
                            let base = f * frame_bytes;
                            let mut sum = 0.0f32;
                            for c in 0..channels {
                                let off = base + c * bytes_per_sample;
                                let sample = if is_float {
                                    f32::from_le_bytes([
                                        slice[off],
                                        slice[off + 1],
                                        slice[off + 2],
                                        slice[off + 3],
                                    ])
                                } else if bytes_per_sample == 2 {
                                    i16::from_le_bytes([slice[off], slice[off + 1]]) as f32 / 32768.0
                                } else {
                                    i32::from_le_bytes([
                                        slice[off],
                                        slice[off + 1],
                                        slice[off + 2],
                                        slice[off + 3],
                                    ]) as f32 / 2147483648.0
                                };
                                sum += sample;
                            }
                            let mono = sum / channels as f32;
                            chunk_energy += mono * mono;
                            chunk_count += 1;
                            mono_f32.push(mono);
                        }
                    }
                }
                let _ = capture_client.ReleaseBuffer(num_frames);
            }

            if chunk_count > 0 {
                let rms = (chunk_energy / chunk_count as f32).sqrt();
                let elapsed = started_at.elapsed();
                if elapsed < Duration::from_millis(160) {
                    noise_sum += rms;
                    noise_chunks += 1;
                    let noise_floor = noise_sum / noise_chunks as f32;
                    vad_threshold = (noise_floor * 2.4).clamp(0.010, 0.060);
                }
                let level = (rms * 5.2).clamp(0.0, 1.0);
                if last_emit.elapsed() >= Duration::from_millis(60)
                    && (level - last_level).abs() >= 0.015
                {
                    last_emit = Instant::now();
                    last_level = level;
                    emit_to_notch(&app, "jarvis-mic-level", level);
                }
                if rms >= vad_threshold {
                    heard_speech = true;
                    voiced_samples = voiced_samples.saturating_add(chunk_count);
                    silence_since = None;
                } else if heard_speech {
                    let s = silence_since.get_or_insert_with(Instant::now);
                    let wait = if voiced_samples >= (sample_rate as usize * 180) / 1000 {
                        VAD_SILENCE_STOP
                    } else {
                        VAD_SILENCE_STOP_BRIEF
                    };
                    if s.elapsed() >= wait {
                        stop.store(true, Ordering::Relaxed);
                        emit_to_notch(&app, "jarvis-mic-autostop", ());
                        break;
                    }
                }
            }
        }

        let _ = audio_client.Stop();
        highpass_dc_filter(&mut mono_f32, sample_rate);
        let mut trimmed = trim_silence_margins(&mono_f32, sample_rate).to_vec();
        normalize_pcm_peak(&mut trimmed);
        let pcm16 = resample_antialiased_to_16k(&trimmed, sample_rate);
        Ok(encode_wav_i16_mono(&pcm16, TARGET_SAMPLE_RATE))
    }
}

// ---------------------------------------------------------------------------
// Bilingual Language Detection & Speech Text Normalization
// ---------------------------------------------------------------------------

fn detect_text_lang(text: &str, hint: &str) -> &'static str {
    let lower = text.to_lowercase();
    let tr_chars = text
        .chars()
        .filter(|c| matches!(c, 'ç' | 'Ç' | 'ğ' | 'Ğ' | 'ı' | 'İ' | 'ö' | 'Ö' | 'ş' | 'Ş' | 'ü' | 'Ü'))
        .count();

    const TR_WORDS: &[&str] = &[
        "efendim", "aciyorum", "açıyorum", "baslatiliyor", "başlatılıyor", "kapattim",
        "kapattım", "ayarladim", "ayarladım", "yuzde", "yüzde", "sistem", "muzik", "müzik",
        "sarki", "şarkı", "sayac", "sayaç", "parlaklik", "parlaklık", "masaustu", "masaüstü",
        "merhaba", "nasil", "nasıl", "lutfen", "lütfen", "tamam", "evet", "hayir", "hayır",
        "tesekkur", "teşekkür", "kamera", "hesap", "ekran", "goster", "göster", "durdur",
        "sonraki", "onceki", "önceki", "sesi", "ac", "aç", "kapat", "gir", "uygulamasina",
        "uygulamasına",
    ];
    const EN_WORDS: &[&str] = &[
        "sir", "opening", "launching", "volume", "brightness", "system", "status", "track",
        "timer", "desktop", "camera", "hello", "please", "thank", "thanks", "what", "how",
        "the", "your", "all", "online", "open", "launch", "start", "close", "stop", "pause",
        "play", "next", "previous", "show", "set", "percent", "music", "song", "battery",
        "nominal", "systems", "ready", "currently", "weather", "settings", "is", "are",
    ];

    let mut tr_score: i32 = (tr_chars as i32) * 3;
    let mut en_score: i32 = 0;

    for raw_tok in lower.split(|c: char| !c.is_alphanumeric()) {
        if raw_tok.is_empty() {
            continue;
        }
        if TR_WORDS.contains(&raw_tok) {
            tr_score += 2;
        }
        if EN_WORDS.contains(&raw_tok) {
            en_score += 2;
        }
    }

    if tr_score > en_score {
        "tr"
    } else if en_score > tr_score {
        "en"
    } else if hint.to_ascii_lowercase().starts_with("en") {
        "en"
    } else {
        "tr"
    }
}

fn strip_markdown_and_urls(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        // Markdown links: [label](url) -> label
        if chars[i] == '[' {
            if let Some(close_bracket) = chars[i + 1..].iter().position(|&c| c == ']') {
                let b_idx = i + 1 + close_bracket;
                if b_idx + 1 < chars.len() && chars[b_idx + 1] == '(' {
                    if let Some(close_paren) = chars[b_idx + 2..].iter().position(|&c| c == ')') {
                        for &c in &chars[i + 1..b_idx] {
                            out.push(c);
                        }
                        i = b_idx + 2 + close_paren + 1;
                        continue;
                    }
                }
            }
        }
        // Raw URLs: skip until whitespace
        if chars[i] == 'h' {
            let tail: String = chars[i..chars.len().min(i + 8)].iter().collect();
            if tail.starts_with("http://") || tail.starts_with("https://") {
                while i < chars.len() && !chars[i].is_whitespace() {
                    i += 1;
                }
                continue;
            }
        }
        if matches!(chars[i], '*' | '`' | '#') {
            i += 1;
            continue;
        }
        if chars[i] == '_' && (i + 1 < chars.len() && chars[i + 1] == '_') {
            i += 2;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn replace_case_insensitive_all(input: &str, needle: &str, replacement: &str) -> String {
    let lower = input.to_lowercase();
    let needle_lower = needle.to_lowercase();
    if needle_lower.is_empty() || !lower.contains(&needle_lower) {
        return input.to_string();
    }
    // Byte-safe fallback when Unicode lowercasing changes length.
    if lower.len() != input.len() {
        return input.replace(needle, replacement);
    }
    let mut out = String::with_capacity(input.len());
    let mut last = 0;
    while let Some(rel) = lower[last..].find(&needle_lower) {
        let start = last + rel;
        out.push_str(&input[last..start]);
        out.push_str(replacement);
        last = start + needle_lower.len();
    }
    out.push_str(&input[last..]);
    out
}

fn replace_percent_tokens(input: &str, is_tr: bool) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        // %50 -> yüzde 50 / 50 percent
        if chars[i] == '%' && i + 1 < chars.len() && chars[i + 1].is_ascii_digit() {
            let mut j = i + 1;
            while j < chars.len() && chars[j].is_ascii_digit() {
                j += 1;
            }
            let num: String = chars[i + 1..j].iter().collect();
            if is_tr {
                out.push_str("yüzde ");
                out.push_str(&num);
            } else {
                out.push_str(&num);
                out.push_str(" percent");
            }
            i = j;
            continue;
        }
        // 50% -> yüzde 50 / 50 percent
        if chars[i].is_ascii_digit() {
            let mut j = i;
            while j < chars.len() && chars[j].is_ascii_digit() {
                j += 1;
            }
            if j < chars.len() && chars[j] == '%' {
                let num: String = chars[i..j].iter().collect();
                if is_tr {
                    out.push_str("yüzde ");
                    out.push_str(&num);
                } else {
                    out.push_str(&num);
                    out.push_str(" percent");
                }
                i = j + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn normalize_spoken_units_and_words(input: &str, is_tr: bool) -> String {
    let tokens: Vec<&str> = input.split_whitespace().collect();
    let mut out: Vec<String> = Vec::with_capacity(tokens.len());
    let mut i = 0;
    while i < tokens.len() {
        let tok = tokens[i];
        let trimmed = tok.trim_matches(|c: char| matches!(c, ',' | '.' | ':' | ';' | '!' | '?'));
        let suffix = &tok[tok.find(trimmed).map(|s| s + trimmed.len()).unwrap_or(tok.len())..];
        let prefix = &tok[..tok.find(trimmed).unwrap_or(0)];

        if is_tr && trimmed.chars().all(|c| c.is_ascii_digit()) && i + 1 < tokens.len() {
            let next_raw = tokens[i + 1];
            let next_clean = next_raw.trim_matches(|c: char| matches!(c, ',' | '.' | ':' | ';' | '!' | '?'));
            let next_suffix = &next_raw[next_raw.find(next_clean).map(|s| s + next_clean.len()).unwrap_or(next_raw.len())..];
            let expanded = match next_clean.to_ascii_lowercase().as_str() {
                "dk" => Some("dakika"),
                "sn" => Some("saniye"),
                "sa" => Some("saat"),
                _ => None,
            };
            if let Some(word) = expanded {
                out.push(format!("{prefix}{trimmed} {word}{next_suffix}"));
                i += 2;
                continue;
            }
        }

        let mapped = if is_tr {
            match trimmed {
                "CPU" | "cpu" => Some("işlemci"),
                "RAM" | "ram" => Some("bellek"),
                "DND" | "dnd" => Some("rahatsız etmeyin"),
                "GB" => Some("gigabayt"),
                "MB" => Some("megabayt"),
                "KB" => Some("kilobayt"),
                _ => None,
            }
        } else {
            match trimmed {
                "DND" | "dnd" => Some("Do Not Disturb"),
                "GB" => Some("gigabytes"),
                "MB" => Some("megabytes"),
                "KB" => Some("kilobytes"),
                _ => None,
            }
        };

        if let Some(rep) = mapped {
            out.push(format!("{prefix}{rep}{suffix}"));
        } else {
            out.push(tok.to_string());
        }
        i += 1;
    }
    out.join(" ")
}

fn strip_parenthetical_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut depth = 0usize;
    let mut buf = String::new();
    for ch in input.chars() {
        if ch == '(' {
            if depth == 0 {
                buf.clear();
            } else {
                buf.push(ch);
            }
            depth += 1;
        } else if ch == ')' && depth > 0 {
            depth -= 1;
            if depth == 0 {
                let inner = buf.trim().to_ascii_lowercase();
                // Drop metadata tags like (Beta), (ms), (fps) that sound unnatural when spoken.
                let is_noise = inner.is_empty()
                    || matches!(inner.as_str(), "beta" | "pro" | "lifetime" | "ms" | "fps" | "gb" | "mb");
                if !is_noise {
                    out.push(' ');
                    out.push_str(buf.trim());
                    out.push(' ');
                }
            } else {
                buf.push(ch);
            }
        } else if depth > 0 {
            buf.push(ch);
        } else {
            out.push(ch);
        }
    }
    if depth > 0 && !buf.is_empty() {
        out.push_str(&buf);
    }
    out
}

fn prepare_text_for_tts(text: &str, lang: &str) -> String {
    let is_tr = !lang.to_ascii_lowercase().starts_with("en");
    let mut s = strip_markdown_and_urls(text);
    s = strip_parenthetical_tags(&s);
    s = replace_case_insensitive_all(&s, "J.A.R.V.I.S.", "Jarvis");
    s = replace_case_insensitive_all(&s, "JARVIS", "Jarvis");
    s = s.replace("°C", if is_tr { " derece" } else { " degrees" });
    s = s.replace('/', if is_tr { " " } else { " " });
    s = replace_percent_tokens(&s, is_tr);
    s = normalize_spoken_units_and_words(&s, is_tr);
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn escape_ssml_xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

fn is_whisper_hallucination(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.is_empty() {
        return true;
    }
    if lower.chars().all(|c| !c.is_alphanumeric()) {
        return true;
    }
    const BAD_PHRASES: &[&str] = &[
        "altyazı",
        "altyazi",
        "izlediğiniz için teşekkür",
        "izlediginiz icin tesekkur",
        "abone ol",
        "thank you for watching",
        "thanks for watching",
        "subtitles by",
        "copyright",
    ];
    BAD_PHRASES.iter().any(|p| lower.contains(p))
}

// ---------------------------------------------------------------------------
// Studio Neural TTS (Multilingual neural voices + 96kbps + retry + OpenAI FB)
// ---------------------------------------------------------------------------

fn select_edge_voices(persona: &str, eff_lang: &str) -> [&'static str; 2] {
    match persona.trim().to_ascii_lowercase().as_str() {
        "brian" => {
            if eff_lang == "en" {
                [
                    "Microsoft Server Speech Text to Speech Voice (en-GB, OliverNeural)",
                    "Microsoft Server Speech Text to Speech Voice (en-US, BrianMultilingualNeural)",
                ]
            } else {
                [
                    "Microsoft Server Speech Text to Speech Voice (en-US, BrianMultilingualNeural)",
                    "Microsoft Server Speech Text to Speech Voice (en-US, AndrewMultilingualNeural)",
                ]
            }
        }
        "ava" => [
            "Microsoft Server Speech Text to Speech Voice (en-US, AvaMultilingualNeural)",
            "Microsoft Server Speech Text to Speech Voice (en-US, EmmaMultilingualNeural)",
        ],
        "classic" => {
            if eff_lang == "en" {
                [
                    "Microsoft Server Speech Text to Speech Voice (en-GB, OliverNeural)",
                    "Microsoft Server Speech Text to Speech Voice (en-US, AndrewMultilingualNeural)",
                ]
            } else {
                [
                    "Microsoft Server Speech Text to Speech Voice (tr-TR, AhmetNeural)",
                    "Microsoft Server Speech Text to Speech Voice (en-US, AndrewMultilingualNeural)",
                ]
            }
        }
        _ => [
            "Microsoft Server Speech Text to Speech Voice (en-US, AndrewMultilingualNeural)",
            "Microsoft Server Speech Text to Speech Voice (en-US, BrianMultilingualNeural)",
        ],
    }
}

struct EdgeTtsJob {
    ssml: String,
    config: msedge_tts::tts::SpeechConfig,
    reply: tokio::sync::oneshot::Sender<Result<Vec<u8>, String>>,
}

static EDGE_TTS_ACTOR: OnceLock<Mutex<Option<tokio::sync::mpsc::Sender<EdgeTtsJob>>>> =
    OnceLock::new();

fn init_edge_rustls() {
    static RUSTLS_INIT: std::sync::Once = std::sync::Once::new();
    RUSTLS_INIT.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

fn ensure_edge_tts_actor() -> tokio::sync::mpsc::Sender<EdgeTtsJob> {
    init_edge_rustls();
    let slot = EDGE_TTS_ACTOR.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = slot.lock() {
        if let Some(tx) = guard.as_ref() {
            if !tx.is_closed() {
                return tx.clone();
            }
        }
        let (tx, mut rx) = tokio::sync::mpsc::channel::<EdgeTtsJob>(8);
        *guard = Some(tx.clone());
        drop(guard);

        tauri::async_runtime::spawn(async move {
            use msedge_tts::tts::client::tokio_runtime::connect_async;

            // Warm TCP+TLS+WebSocket handshake immediately so the first reply
            // speaks without paying a cold connect round-trip.
            let mut conn = match tokio::time::timeout(Duration::from_millis(3200), connect_async()).await {
                Ok(Ok(c)) => Some((c, Instant::now())),
                _ => None,
            };

            loop {
                let job = match tokio::time::timeout(Duration::from_secs(24), rx.recv()).await {
                    Ok(Some(j)) => j,
                    // 24s idle timeout or channel dropped on Jarvis close:
                    // close socket cleanly so idle cost stays strictly zero.
                    _ => break,
                };

                let mut result: Option<Result<Vec<u8>, String>> = None;

                // Try warm socket first if younger than 24s.
                if let Some((mut client, last_used)) = conn.take() {
                    if last_used.elapsed() < Duration::from_secs(24) {
                        match tokio::time::timeout(
                            Duration::from_millis(4200),
                            client.synthesize(&job.ssml, &job.config),
                        )
                        .await
                        {
                            Ok(Ok(output)) if output.audio_bytes.len() >= 100 => {
                                conn = Some((client, Instant::now()));
                                result = Some(Ok(output.audio_bytes));
                            }
                            Ok(Ok(_)) => {
                                conn = Some((client, Instant::now()));
                                result = Some(Err("edge_tts_empty".to_string()));
                            }
                            Ok(Err(e)) => {
                                let msg = format!("edge_tts_synth: {e}");
                                if msg.contains("format") || msg.contains("Invalid") {
                                    result = Some(Err(msg));
                                }
                                // Otherwise fall through and reconnect once below.
                            }
                            Err(_) => {
                                // Stale socket timeout; drop it and reconnect below.
                            }
                        }
                    }
                }

                if result.is_none() {
                    let fresh = match tokio::time::timeout(
                        Duration::from_millis(3200),
                        connect_async(),
                    )
                    .await
                    {
                        Ok(Ok(c)) => Ok(c),
                        Ok(Err(e)) => Err(format!("edge_tts_connect: {e}")),
                        Err(_) => Err("edge_tts_connect_timeout".to_string()),
                    };
                    match fresh {
                        Ok(mut client) => {
                            match tokio::time::timeout(
                                Duration::from_millis(4500),
                                client.synthesize(&job.ssml, &job.config),
                            )
                            .await
                            {
                                Ok(Ok(output)) if output.audio_bytes.len() >= 100 => {
                                    conn = Some((client, Instant::now()));
                                    result = Some(Ok(output.audio_bytes));
                                }
                                Ok(Ok(_)) => {
                                    conn = Some((client, Instant::now()));
                                    result = Some(Err("edge_tts_empty".to_string()));
                                }
                                Ok(Err(e)) => {
                                    result = Some(Err(format!("edge_tts_synth: {e}")));
                                }
                                Err(_) => {
                                    result = Some(Err("edge_tts_synth_timeout".to_string()));
                                }
                            }
                        }
                        Err(e) => {
                            result = Some(Err(e));
                        }
                    }
                }

                let _ = job
                    .reply
                    .send(result.unwrap_or_else(|| Err("edge_tts_failed".to_string())));
            }
        });

        return tx;
    }

    let (tx, _rx) = tokio::sync::mpsc::channel::<EdgeTtsJob>(1);
    tx
}

fn shutdown_edge_tts_actor() {
    if let Some(slot) = EDGE_TTS_ACTOR.get() {
        if let Ok(mut guard) = slot.lock() {
            let _ = guard.take();
        }
    }
}

async fn synthesize_edge_neural_mp3(
    text: &str,
    lang: &str,
    persona: &str,
) -> Result<Vec<u8>, String> {
    use msedge_tts::tts::SpeechConfig;

    let eff_lang = detect_text_lang(text, lang);
    let spoken = prepare_text_for_tts(text, eff_lang);
    if spoken.is_empty() {
        return Err("edge_tts_empty_text".to_string());
    }
    let safe_ssml = escape_ssml_xml(&spoken);
    let voices = select_edge_voices(persona, eff_lang);
    let audio_format = "audio-24khz-48kbitrate-mono-mp3";
    let tx = ensure_edge_tts_actor();

    let mut last_err = String::from("edge_tts_failed");
    for voice_name in voices {
        let config = SpeechConfig {
            voice_name: voice_name.to_string(),
            audio_format: audio_format.to_string(),
            pitch: 0,
            rate: 0,
            volume: 0,
        };
        let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
        let job = EdgeTtsJob {
            ssml: safe_ssml.clone(),
            config,
            reply: reply_tx,
        };
        if tx.send(job).await.is_err() {
            // Actor exited after idle timeout; respawn once.
            let retry_tx = ensure_edge_tts_actor();
            let (r_tx, r_rx) = tokio::sync::oneshot::channel();
            let retry_job = EdgeTtsJob {
                ssml: safe_ssml.clone(),
                config: SpeechConfig {
                    voice_name: voice_name.to_string(),
                    audio_format: audio_format.to_string(),
                    pitch: 0,
                    rate: 0,
                    volume: 0,
                },
                reply: r_tx,
            };
            if retry_tx.send(retry_job).await.is_err() {
                last_err = "edge_tts_actor_closed".to_string();
                continue;
            }
            match tokio::time::timeout(Duration::from_secs(9), r_rx).await {
                Ok(Ok(Ok(bytes))) => return Ok(bytes),
                Ok(Ok(Err(e))) => last_err = e,
                Ok(Err(_)) => last_err = "edge_tts_reply_dropped".to_string(),
                Err(_) => last_err = "edge_tts_job_timeout".to_string(),
            }
            continue;
        }
        match tokio::time::timeout(Duration::from_secs(9), reply_rx).await {
            Ok(Ok(Ok(bytes))) => return Ok(bytes),
            Ok(Ok(Err(e))) => last_err = e,
            Ok(Err(_)) => last_err = "edge_tts_reply_dropped".to_string(),
            Err(_) => last_err = "edge_tts_job_timeout".to_string(),
        }
    }
    crate::diagnostics::log(&format!("jarvis edge_tts failed: {last_err}"));
    Err(last_err)
}

async fn try_openai_tts_mp3(app: &AppHandle, text: &str, persona: &str) -> Option<Vec<u8>> {
    let key = read_local_setting(app, "kiro-ai-key-openai")?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .ok()?;
    let voice = if persona.eq_ignore_ascii_case("ava") {
        "nova"
    } else {
        "onyx"
    };
    let payload = serde_json::json!({
        "model": "gpt-4o-mini-tts",
        "voice": voice,
        "input": text,
        "response_format": "mp3"
    });
    let resp = client
        .post("https://api.openai.com/v1/audio/speech")
        .header("Authorization", format!("Bearer {key}"))
        .json(&payload)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    if bytes.len() >= 256 {
        Some(bytes.to_vec())
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// On-demand Local whisper.cpp Engine (ggml-org/whisper.cpp, zero idle cost)
// ---------------------------------------------------------------------------

fn stt_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("stt_dir_error: {e}"))?;
    Ok(base.join("jarvis-stt"))
}

fn find_whisper_cli(dir: &Path) -> Option<PathBuf> {
    let direct = dir.join("whisper-cli.exe");
    if direct.exists() {
        return Some(direct);
    }
    let release = dir.join("Release").join("whisper-cli.exe");
    if release.exists() {
        return Some(release);
    }
    let main_direct = dir.join("main.exe");
    if main_direct.exists() {
        return Some(main_direct);
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(found) = find_whisper_cli(&p) {
                    return Some(found);
                }
            } else if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case("whisper-cli.exe") {
                    return Some(p);
                }
            }
        }
    }
    None
}

fn stt_paths(app: &AppHandle) -> Option<(PathBuf, PathBuf)> {
    let dir = stt_dir(app).ok()?;
    let model = dir.join(WHISPER_MODEL_FILE);
    if !model.exists() {
        return None;
    }
    let exe = find_whisper_cli(&dir)?;
    Some((exe, model))
}

async fn download_atomic(url: &str, dest: &Path) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| format!("dl_client: {e}"))?;
    let resp = client
        .get(url)
        .header("User-Agent", "Kiro")
        .send()
        .await
        .map_err(|e| format!("dl_send: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("dl_http_{}", resp.status().as_u16()));
    }
    let bytes = resp.bytes().await.map_err(|e| format!("dl_read: {e}"))?;
    if bytes.len() < 10_000 {
        return Err("dl_too_small".to_string());
    }
    let part = dest.with_extension("part");
    std::fs::write(&part, &bytes).map_err(|e| format!("dl_write: {e}"))?;
    if std::fs::rename(&part, dest).is_err() {
        let _ = std::fs::remove_file(&part);
        std::fs::write(dest, &bytes).map_err(|e| format!("dl_write_fb: {e}"))?;
    }
    Ok(())
}

fn extract_zip_silent(zip_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let mut cmd = std::process::Command::new("tar.exe");
    cmd.args(["-xf"])
        .arg(zip_path)
        .args(["-C"])
        .arg(dest_dir);
    #[cfg(kiro_windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let status = cmd.status().map_err(|e| format!("tar_spawn: {e}"))?;
    if !status.success() {
        return Err("tar_extract_failed".to_string());
    }
    Ok(())
}

async fn ensure_whisper_ready(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    if let Some(paths) = stt_paths(app) {
        return Ok(paths);
    }
    let lock = STT_SETUP_LOCK.get_or_init(|| tokio::sync::Mutex::new(()));
    let _guard = lock.lock().await;
    if let Some(paths) = stt_paths(app) {
        return Ok(paths);
    }

    let dir = stt_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("stt_mkdir: {e}"))?;

    if find_whisper_cli(&dir).is_none() {
        let _ = app.emit("jarvis-stt-progress", "engine");
        let zip_path = dir.join("whisper-bin-x64.zip");
        download_atomic(WHISPER_BIN_URL, &zip_path).await?;
        let zip_bg = zip_path.clone();
        let dir_bg = dir.clone();
        tokio::task::spawn_blocking(move || extract_zip_silent(&zip_bg, &dir_bg))
            .await
            .map_err(|_| "tar_join".to_string())??;
        let _ = std::fs::remove_file(&zip_path);
    }

    let model_path = dir.join(WHISPER_MODEL_FILE);
    if !model_path.exists() {
        let _ = app.emit("jarvis-stt-progress", "model");
        download_atomic(WHISPER_MODEL_URL, &model_path).await?;
    }

    // Remove legacy smaller model once the upgraded small-q5_1 model is present.
    let old_model = dir.join(WHISPER_OLD_MODEL_FILE);
    if model_path.exists() && old_model.exists() {
        let _ = std::fs::remove_file(&old_model);
    }

    let _ = app.emit("jarvis-stt-progress", "ready");
    stt_paths(app).ok_or_else(|| "stt_missing_after_setup".to_string())
}

fn parse_whisper_detected_lang(stderr: &str) -> Option<&'static str> {
    for line in stderr.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(pos) = lower.find("auto-detected language:") {
            let tail = lower[pos + "auto-detected language:".len()..].trim();
            let code = tail
                .split(|c: char| !c.is_ascii_alphabetic())
                .next()
                .unwrap_or("");
            match code {
                "en" => return Some("en"),
                "tr" | "az" | "tk" => return Some("tr"),
                _ => {}
            }
        }
    }
    None
}

fn transcribe_with_whisper_cpp(
    exe: &Path,
    model: &Path,
    wav: &[u8],
    lang_hint: &str,
) -> Result<(String, String), String> {
    let tmp = std::env::temp_dir().join(format!(
        "kiro-jarvis-{}-{}.wav",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));
    struct TmpGuard(PathBuf);
    impl Drop for TmpGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    let _guard = TmpGuard(tmp.clone());
    std::fs::write(&tmp, wav).map_err(|e| format!("wav_tmp: {e}"))?;

    let pcm_bytes = wav.len().saturating_sub(44);
    let audio_secs = pcm_bytes as f64 / (TARGET_SAMPLE_RATE as f64 * 2.0);
    let raw_ctx = ((audio_secs + 1.5) * 50.0).ceil() as usize;
    let audio_ctx = raw_ctx.div_ceil(64).saturating_mul(64).clamp(384, 1500).to_string();

    let threads = std::thread::available_parallelism()
        .map(|n| (n.get() / 2).clamp(2, 8).min(n.get()))
        .unwrap_or(4)
        .to_string();

    let mut cmd = std::process::Command::new(exe);
    cmd.args(["-m"])
        .arg(model)
        .args(["-f"])
        .arg(&tmp)
        .args([
            "-l",
            "auto",
            "--audio-ctx",
            &audio_ctx,
            "--prompt",
            WHISPER_BILINGUAL_PROMPT,
            "--suppress-nst",
            "--beam-size",
            "1",
            "--best-of",
            "1",
            "--no-timestamps",
            "-nt",
            "-t",
        ])
        .arg(&threads);
    #[cfg(kiro_windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("whisper_spawn: {e}"))?;
    if !out.status.success() {
        return Err("whisper_failed".to_string());
    }
    let raw = String::from_utf8_lossy(&out.stdout);
    let cleaned = raw
        .lines()
        .map(str::trim)
        .filter(|l| {
            !l.is_empty()
                && !l.contains("[BLANK_AUDIO]")
                && !l.starts_with('[')
                && !l.starts_with('(')
        })
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string();
    if is_whisper_hallucination(&cleaned) {
        return Ok((String::new(), lang_hint.to_string()));
    }
    let stderr = String::from_utf8_lossy(&out.stderr);
    let detected = parse_whisper_detected_lang(&stderr)
        .unwrap_or_else(|| detect_text_lang(&cleaned, lang_hint));
    Ok((cleaned, detected.to_string()))
}

// ---------------------------------------------------------------------------
// Native Windows OneCore / WinRT TTS (offline fallback)
// ---------------------------------------------------------------------------

#[cfg(kiro_windows)]
fn synthesize_windows_tts_wav(text: &str, lang: &str) -> Result<Vec<u8>, String> {
    use windows::core::HSTRING;
    use windows::Media::SpeechSynthesis::SpeechSynthesizer;
    use windows::Storage::Streams::DataReader;

    let synth = SpeechSynthesizer::new().map_err(|e| format!("tts_init: {e}"))?;
    let want_prefix = if lang.to_ascii_lowercase().starts_with("en") {
        "en"
    } else {
        "tr"
    };
    if let Ok(voices) = SpeechSynthesizer::AllVoices() {
        let mut chosen = None;
        let count = voices.Size().unwrap_or(0);
        for i in 0..count {
            if let Ok(v) = voices.GetAt(i) {
                let vlang = v
                    .Language()
                    .map(|s| s.to_string_lossy().to_ascii_lowercase())
                    .unwrap_or_default();
                if vlang.starts_with(want_prefix) {
                    let is_male = matches!(
                        v.Gender(),
                        Ok(windows::Media::SpeechSynthesis::VoiceGender::Male)
                    );
                    if chosen.is_none() || is_male {
                        chosen = Some(v);
                        if is_male {
                            break;
                        }
                    }
                }
            }
        }
        if let Some(voice) = chosen {
            let _ = synth.SetVoice(&voice);
        }
    }

    let op = synth
        .SynthesizeTextToStreamAsync(&HSTRING::from(text))
        .map_err(|e| format!("tts_synth: {e}"))?;
    let stream = op.get().map_err(|e| format!("tts_wait: {e}"))?;
    let size = stream.Size().map_err(|e| format!("tts_size: {e}"))? as u32;
    if size == 0 || size > 4 * 1024 * 1024 {
        return Err("tts_empty".to_string());
    }
    let input = stream
        .GetInputStreamAt(0)
        .map_err(|e| format!("tts_stream: {e}"))?;
    let reader = DataReader::CreateDataReader(&input).map_err(|e| format!("tts_reader: {e}"))?;
    let loaded = reader
        .LoadAsync(size)
        .map_err(|e| format!("tts_load: {e}"))?
        .get()
        .map_err(|e| format!("tts_load_wait: {e}"))?;
    let mut buf = vec![0u8; loaded as usize];
    reader
        .ReadBytes(&mut buf)
        .map_err(|e| format!("tts_read: {e}"))?;
    Ok(buf)
}

#[cfg(not(kiro_windows))]
fn synthesize_windows_tts_wav(_text: &str, _lang: &str) -> Result<Vec<u8>, String> {
    Err("tts_unsupported".to_string())
}

fn read_local_setting(app: &AppHandle, key: &str) -> Option<String> {
    crate::utils::get_setting_str(app, key).filter(|v| !v.trim().is_empty())
}

fn build_wav_multipart(wav: &[u8], model: &str, prompt: &str) -> (String, Vec<u8>) {
    let boundary = "----KiroJarvisBoundary7f9c2a";
    let mut body: Vec<u8> = Vec::with_capacity(wav.len() + prompt.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n").as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\n{prompt}\r\n").as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    body.extend_from_slice(wav);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

async fn try_groq_fast_transcribe(app: &AppHandle, wav: &[u8]) -> Option<String> {
    let key = read_local_setting(app, "kiro-ai-key-groq")?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(3500))
        .build()
        .ok()?;
    let (ct, body) = build_wav_multipart(wav, "whisper-large-v3-turbo", WHISPER_BILINGUAL_PROMPT);
    let resp = client
        .post("https://api.groq.com/openai/v1/audio/transcriptions")
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", ct)
        .body(body)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<serde_json::Value>().await.ok()?;
    let t = val.get("text").and_then(|v| v.as_str()).map(str::trim)?;
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

async fn try_local_key_transcribe(app: &AppHandle, wav: Vec<u8>, _lang_hint: &str) -> Option<String> {
    let client = http_client().ok()?;

    // 1. Groq Whisper Turbo (auto-detect TR/EN with bilingual prompt)
    if let Some(key) = read_local_setting(app, "kiro-ai-key-groq") {
        let (ct, body) = build_wav_multipart(&wav, "whisper-large-v3-turbo", WHISPER_BILINGUAL_PROMPT);
        if let Ok(resp) = client
            .post("https://api.groq.com/openai/v1/audio/transcriptions")
            .header("Authorization", format!("Bearer {key}"))
            .header("Content-Type", ct)
            .body(body)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.get("text").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
        }
    }

    // 2. Gemini inline audio WAV
    if let Some(key) = read_local_setting(app, "kiro-ai-key-gemini") {
        let b64 = BASE64_STD.encode(&wav);
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={key}"
        );
        let payload = serde_json::json!({
            "contents": [{
                "role": "user",
                "parts": [
                    { "text": "Transcribe the spoken audio verbatim in its original language (Turkish or English). Output ONLY the transcript text with no quotes or explanation." },
                    { "inlineData": { "mimeType": "audio/wav", "data": b64 } }
                ]
            }],
            "generationConfig": { "temperature": 0, "maxOutputTokens": 200 }
        });
        if let Ok(resp) = client.post(url).json(&payload).send().await {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val
                        .pointer("/candidates/0/content/parts/0/text")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                    {
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
        }
    }

    // 3. OpenRouter audio-capable models (input_audio WAV)
    if let Some(key) = read_local_setting(app, "kiro-ai-key-openrouter") {
        let b64 = BASE64_STD.encode(&wav);
        let audio_models = [
            "google/gemini-2.5-flash",
            "google/gemini-2.0-flash-001",
            "openai/gpt-4o-mini-audio-preview",
        ];
        for model in audio_models {
            let payload = serde_json::json!({
                "model": model,
                "messages": [{
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Transcribe the spoken audio verbatim in its original language (Turkish or English). Output ONLY the transcript text with no quotes or explanation."
                        },
                        {
                            "type": "input_audio",
                            "input_audio": { "data": b64, "format": "wav" }
                        }
                    ]
                }],
                "temperature": 0,
                "max_tokens": 220
            });
            if let Ok(resp) = client
                .post("https://openrouter.ai/api/v1/chat/completions")
                .header("Authorization", format!("Bearer {key}"))
                .header("HTTP-Referer", "https://kiro.app")
                .header("X-Title", "Kiro")
                .json(&payload)
                .send()
                .await
            {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<serde_json::Value>().await {
                        if let Some(t) = val
                            .pointer("/choices/0/message/content")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                        {
                            if !t.is_empty() {
                                return Some(t.to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    // 4. OpenAI Whisper (auto-detect TR/EN with bilingual prompt)
    if let Some(key) = read_local_setting(app, "kiro-ai-key-openai") {
        let (ct, body) = build_wav_multipart(&wav, "whisper-1", WHISPER_BILINGUAL_PROMPT);
        if let Ok(resp) = client
            .post("https://api.openai.com/v1/audio/transcriptions")
            .header("Authorization", format!("Bearer {key}"))
            .header("Content-Type", ct)
            .body(body)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.get("text").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
        }
    }

    None
}

fn normalize_tr_ascii(s: &str) -> String {
    s.trim()
        .replace('İ', "i")
        .replace('I', "i")
        .to_lowercase()
        .replace('\u{0307}', "")
        .replace('ı', "i")
        .replace('ğ', "g")
        .replace('ü', "u")
        .replace('ş', "s")
        .replace('ö', "o")
        .replace('ç', "c")
}

fn resolve_jarvis_target(query: &str) -> Option<(&'static str, &'static str)> {
    let q = normalize_tr_ascii(query);
    if q.is_empty() {
        return None;
    }
    let table: &[(&[&str], &'static str, &'static str)] = &[
        (&["kamera", "camera"], "Kamera", "microsoft.windows.camera:"),
        (&["hesap makinesi", "hesap makina", "calc", "calculator"], "Hesap Makinesi", "calc.exe"),
        (&["ekran goruntu", "ekran alinti", "snipping", "screenshot", "ss"], "Ekran Alıntısı", "ms-screenclip:"),
        (&["dosya gezgin", "dosyalar", "explorer", "file explorer"], "Dosya Gezgini", "explorer.exe"),
        (&["gorev yoneticisi", "task manager", "taskmgr"], "Görev Yöneticisi", "taskmgr.exe"),
        (&["paint", "mspaint"], "Paint", "mspaint.exe"),
        (&["saat", "alarm", "clock"], "Saat", "ms-clock:"),
        (&["magaza", "microsoft store", "store"], "Microsoft Store", "ms-windows-store:"),
        (&["windows ayar", "sistem ayar", "ms-settings"], "Windows Ayarları", "ms-settings:"),
        (&["ses kaydedici", "sound recorder", "voice recorder"], "Ses Kaydedici", "ms-soundrecorder:"),
        (&["terminal", "powershell", "komut istemi", "cmd"], "Terminal", "wt.exe"),
        (&["fotograflar", "photos", "galeri"], "Fotoğraflar", "ms-photos:"),
        (&["youtube"], "YouTube", "https://www.youtube.com"),
        (&["google"], "Google", "https://www.google.com"),
        (&["chatgpt"], "ChatGPT", "https://chatgpt.com"),
        (&["instagram"], "Instagram", "https://www.instagram.com"),
        (&["whatsapp"], "WhatsApp", "https://web.whatsapp.com"),
        (&["github"], "GitHub", "https://github.com"),
        (&["gmail"], "Gmail", "https://mail.google.com"),
        (&["twitter", "x"], "X", "https://x.com"),
    ];
    for (keys, label, target) in table {
        if keys.iter().any(|&k| {
            if k == "x" || k == "ss" {
                q == k
            } else {
                q == k || q.contains(k)
            }
        }) {
            return Some((label, target));
        }
    }
    None
}

#[cfg(kiro_windows)]
fn spawn_shell_target(target: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.args(["/C", "start", "", target])
        .creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("launch_spawn: {e}"))
}

#[tauri::command]
pub fn jarvis_launch_target(query: String) -> Result<String, String> {
    #[cfg(not(kiro_windows))]
    {
        let _ = query;
        return Err("target_unsupported".to_string());
    }
    #[cfg(kiro_windows)]
    {
        let (label, target) =
            resolve_jarvis_target(&query).ok_or_else(|| "target_not_found".to_string())?;
        if target == "wt.exe" {
            if spawn_shell_target("wt.exe").is_ok() {
                return Ok(label.to_string());
            }
            spawn_shell_target("powershell.exe")?;
            return Ok(label.to_string());
        }
        spawn_shell_target(target)?;
        Ok(label.to_string())
    }
}

fn resolve_close_app_image(query: &str) -> Option<(&'static str, &'static str)> {
    let q = normalize_tr_ascii(query);
    if q.is_empty() {
        return None;
    }
    const BLOCKED: &[&str] = &[
        "explorer", "csrss", "lsass", "wininit", "svchost", "dwm", "kiro", "system", "smss", "services",
    ];
    if BLOCKED.iter().any(|&b| q == b || q.contains(b)) {
        return None;
    }
    let table: &[(&[&str], &'static str, &'static str)] = &[
        (&["chrome", "google chrome"], "Chrome", "chrome.exe"),
        (&["edge", "microsoft edge"], "Edge", "msedge.exe"),
        (&["firefox", "mozilla"], "Firefox", "firefox.exe"),
        (&["brave"], "Brave", "brave.exe"),
        (&["opera"], "Opera", "opera.exe"),
        (&["spotify"], "Spotify", "Spotify.exe"),
        (&["discord"], "Discord", "Discord.exe"),
        (&["steam"], "Steam", "steam.exe"),
        (&["notepad", "not defteri"], "Not Defteri", "notepad.exe"),
        (&["calc", "calculator", "hesap makinesi", "hesap makina"], "Hesap Makinesi", "CalculatorApp.exe"),
        (&["paint", "mspaint"], "Paint", "mspaint.exe"),
        (&["vscode", "vs code", "visual studio code", "code"], "VS Code", "Code.exe"),
        (&["telegram"], "Telegram", "Telegram.exe"),
        (&["whatsapp"], "WhatsApp", "WhatsApp.exe"),
        (&["obs", "obs studio"], "OBS Studio", "obs64.exe"),
        (&["vlc"], "VLC", "vlc.exe"),
        (&["word", "winword"], "Word", "WINWORD.EXE"),
        (&["excel"], "Excel", "EXCEL.EXE"),
        (&["powerpoint"], "PowerPoint", "POWERPNT.EXE"),
        (&["teams", "microsoft teams"], "Teams", "ms-teams.exe"),
        (&["zoom"], "Zoom", "Zoom.exe"),
        (&["kamera", "camera"], "Kamera", "WindowsCamera.exe"),
    ];
    for (keys, label, image) in table {
        if keys.iter().any(|&k| q == k || q.contains(k)) {
            return Some((label, image));
        }
    }
    None
}

fn resolve_user_folder(folder: &str) -> Option<(&'static str, PathBuf)> {
    let q = normalize_tr_ascii(folder);
    if q.is_empty() {
        return None;
    }
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)?;
    let (label, sub) = if q.contains("kiro_drop") || q.contains("kiro drop") || q.contains("kirodrop") {
        ("Kiro Drop", "Downloads\\Kiro Drop")
    } else if q.contains("download") || q.contains("indirilen") {
        ("İndirilenler", "Downloads")
    } else if q.contains("desktop") || q.contains("masaustu") {
        ("Masaüstü", "Desktop")
    } else if q.contains("document") || q.contains("belge") {
        ("Belgeler", "Documents")
    } else if q.contains("picture") || q.contains("resim") || q.contains("fotograf") {
        ("Resimler", "Pictures")
    } else if q.contains("music") || q.contains("muzik") {
        ("Müzik", "Music")
    } else if q.contains("video") {
        ("Videolar", "Videos")
    } else {
        return None;
    };
    Some((label, home.join(sub)))
}

#[tauri::command]
pub fn jarvis_close_app(query: String) -> Result<String, String> {
    #[cfg(not(kiro_windows))]
    {
        let _ = query;
        return Err("close_unsupported".to_string());
    }
    #[cfg(kiro_windows)]
    {
        use std::os::windows::process::CommandExt;
        let (label, image) =
            resolve_close_app_image(&query).ok_or_else(|| "close_not_allowed".to_string())?;
        let mut cmd = std::process::Command::new("taskkill");
        cmd.args(["/IM", image, "/T"])
            .creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        let status = cmd.status().map_err(|e| format!("close_spawn: {e}"))?;
        if status.success() {
            Ok(label.to_string())
        } else {
            Err("close_not_running".to_string())
        }
    }
}

#[tauri::command]
pub fn jarvis_open_folder(folder: String) -> Result<String, String> {
    #[cfg(not(kiro_windows))]
    {
        let _ = folder;
        return Err("folder_unsupported".to_string());
    }
    #[cfg(kiro_windows)]
    {
        use std::os::windows::process::CommandExt;
        let (label, path) =
            resolve_user_folder(&folder).ok_or_else(|| "folder_not_found".to_string())?;
        if !path.exists() {
            let _ = std::fs::create_dir_all(&path);
        }
        std::process::Command::new("explorer.exe")
            .arg(&path)
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("folder_spawn: {e}"))?;
        Ok(label.to_string())
    }
}

#[tauri::command]
pub fn jarvis_create_note(app: AppHandle, text: String) -> Result<String, String> {
    let body = text.trim();
    if body.is_empty() {
        return Err("note_empty".to_string());
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("notes.json");

    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let note_id = format!("j-{now_ms:x}");
    let new_note = serde_json::json!({
        "id": note_id,
        "text": body,
        "updated": now_ms,
    });

    let mut notes: Vec<serde_json::Value> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .and_then(|val| val.get("notes").and_then(|n| n.as_array()).cloned())
        .unwrap_or_default();
    notes.insert(0, new_note);

    let notebook = serde_json::json!({
        "notes": notes,
        "active": note_id,
    });
    let encoded = serde_json::to_string(&notebook).map_err(|e| e.to_string())?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, &encoded).map_err(|e| e.to_string())?;
    if std::fs::rename(&temp, &path).is_err() {
        let _ = std::fs::remove_file(&temp);
        std::fs::write(&path, &encoded).map_err(|e| e.to_string())?;
    }

    let _ = app.emit("notes-updated", ());
    crate::on_demand_windows::open(&app, crate::on_demand_windows::NOTEPAD);
    let preview: String = body.chars().take(36).collect();
    Ok(preview)
}

fn build_local_jarvis_system_prompt(lang: &str, context: &serde_json::Value) -> String {
    let ctx_json = serde_json::to_string(context).unwrap_or_else(|_| "{}".to_string());
    let ctx_clipped: String = ctx_json.chars().take(1400).collect();
    let style = if lang.to_ascii_lowercase().starts_with("en") {
        "Default language is English. Be sharp, concise, calm, and politely Stark-style ('Sir' subtly when natural, max 1-3 short sentences). Match the user's language."
    } else {
        "Varsayılan dil Türkçe. Kısa, zeki, nazik ve hafif 'Efendim' tonlu cevaplar ver (en fazla 1-3 cümle). İngilizce yazılırsa İngilizce cevapla."
    };
    [
        "You are J.A.R.V.I.S. inside Kiro (a sleek Windows desktop notch assistant inspired by Iron Man).",
        style,
        "Always reply with ONLY a valid JSON object (no markdown fences, no extra prose):",
        r#"{"reply":"short HUD text","speak":"natural spoken text without markdown","actions":[...]}"#,
        "Allowed action objects (omit or keep [] if no PC action is requested):",
        r#"- {"type":"set_volume","value":0..100}"#,
        r#"- {"type":"mute","muted":true|false}"#,
        r#"- {"type":"set_brightness","value":0..100}"#,
        r#"- {"type":"media","cmd":"play_pause"|"next"|"previous"}"#,
        r#"- {"type":"open_app","query":"short app name like kamera or spotify"}"#,
        r#"- {"type":"close_app","query":"short app name like chrome or spotify"}"#,
        r#"- {"type":"open_folder","folder":"downloads"|"desktop"|"documents"|"pictures"|"music"|"videos"|"kiro_drop"}"#,
        r#"- {"type":"create_note","text":"note content"}"#,
        r#"- {"type":"open_url","url":"https://..."}"#,
        r#"- {"type":"wifi","enabled":true|false}"#,
        r#"- {"type":"bluetooth","enabled":true|false}"#,
        r#"- {"type":"dnd","enabled":true|false}"#,
        r#"- {"type":"battery_saver","enabled":true|false}"#,
        r#"- {"type":"keep_awake","enabled":true|false}"#,
        r#"- {"type":"timer","seconds":number}"#,
        r#"- {"type":"pomodoro"}"#,
        r#"- {"type":"widget","id":"clock"|"weather"|"system"|"media"|"note"|"water"|"calendar"|"pomodoro"|"prayer"}"#,
        r#"- {"type":"power","action":"lock"|"sleep"|"restart"|"shutdown"}"#,
        r#"- {"type":"open_settings"} | {"type":"open_notepad"} | {"type":"open_calendar"} | {"type":"open_lyrics"} | {"type":"open_drop"} | {"type":"show_desktop"} | {"type":"toggle_dock"}"#,
        r#"- {"type":"set_theme","theme":"celestial"|"aurora"|"snow"|"gilded"|"eclipse"|"helios"|"rain"|"leaves"|"blossom"|"off"}"#,
        r#"- {"type":"set_style","style":"solid"|"frosted"|"liquid"|"material"|"obsidian"|"noir"}"#,
        r#"- {"type":"soundscape","channel":"rain"|"brown"|"fire"|"ocean"|"all","enabled":true|false}"#,
        r#"- {"type":"copy_clipboard","text":"string"}"#,
        "Live PC state (use accurately when asked about CPU, RAM, battery, volume, brightness, music, time):",
        &ctx_clipped,
    ]
    .join("\n")
}

fn sanitize_local_jarvis_actions(raw: Option<&serde_json::Value>) -> Vec<serde_json::Value> {
    let Some(arr) = raw.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    const ALLOWED_MEDIA: &[&str] = &["play_pause", "next", "previous"];
    const ALLOWED_WIDGETS: &[&str] = &[
        "clock", "weather", "system", "media", "note", "water", "calendar", "pomodoro", "prayer",
    ];
    const ALLOWED_POWER: &[&str] = &["lock", "sleep", "restart", "shutdown"];
    let mut out = Vec::new();
    for item in arr.iter().take(4) {
        let Some(obj) = item.as_object() else { continue };
        let Some(kind) = obj.get("type").and_then(|v| v.as_str()).map(str::trim) else {
            continue;
        };
        match kind {
            "set_volume" | "set_brightness" => {
                if let Some(n) = obj.get("value").and_then(|v| v.as_f64()) {
                    let clamped = n.round().clamp(0.0, 100.0) as i64;
                    out.push(serde_json::json!({ "type": kind, "value": clamped }));
                }
            }
            "mute" => {
                let muted = obj.get("muted").and_then(|v| v.as_bool()).unwrap_or(false);
                out.push(serde_json::json!({ "type": kind, "muted": muted }));
            }
            "media" => {
                if let Some(cmd) = obj.get("cmd").and_then(|v| v.as_str()) {
                    if ALLOWED_MEDIA.contains(&cmd) {
                        out.push(serde_json::json!({ "type": kind, "cmd": cmd }));
                    }
                }
            }
            "open_app" | "close_app" => {
                if let Some(q) = obj.get("query").and_then(|v| v.as_str()).map(str::trim) {
                    if !q.is_empty() {
                        let clipped: String = q.chars().take(80).collect();
                        out.push(serde_json::json!({ "type": kind, "query": clipped }));
                    }
                }
            }
            "open_folder" => {
                if let Some(f) = obj.get("folder").and_then(|v| v.as_str()).map(str::trim) {
                    if !f.is_empty() {
                        let clipped: String = f.chars().take(48).collect();
                        out.push(serde_json::json!({ "type": kind, "folder": clipped }));
                    }
                }
            }
            "create_note" => {
                if let Some(txt) = obj.get("text").and_then(|v| v.as_str()).map(str::trim) {
                    if !txt.is_empty() {
                        let clipped: String = txt.chars().take(2000).collect();
                        out.push(serde_json::json!({ "type": kind, "text": clipped }));
                    }
                }
            }
            "open_url" => {
                if let Some(u) = obj.get("url").and_then(|v| v.as_str()).map(str::trim) {
                    if u.starts_with("https://") || u.starts_with("http://") {
                        let clipped: String = u.chars().take(300).collect();
                        out.push(serde_json::json!({ "type": kind, "url": clipped }));
                    }
                }
            }
            "wifi" | "bluetooth" | "dnd" | "battery_saver" | "keep_awake" => {
                let en = obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                out.push(serde_json::json!({ "type": kind, "enabled": en }));
            }
            "timer" => {
                if let Some(n) = obj.get("seconds").and_then(|v| v.as_f64()) {
                    let sec = n.round() as i64;
                    if (5..=86400).contains(&sec) {
                        out.push(serde_json::json!({ "type": kind, "seconds": sec }));
                    }
                }
            }
            "pomodoro" | "open_settings" | "open_notepad" | "open_calendar" | "open_lyrics"
            | "open_drop" | "show_desktop" | "toggle_dock" => {
                out.push(serde_json::json!({ "type": kind }));
            }
            "set_theme" => {
                if let Some(t) = obj.get("theme").and_then(|v| v.as_str()).map(str::trim) {
                    if !t.is_empty() && t.len() <= 32 {
                        out.push(serde_json::json!({ "type": kind, "theme": t }));
                    }
                }
            }
            "set_style" => {
                const ALLOWED_STYLES: &[&str] =
                    &["solid", "frosted", "liquid", "material", "obsidian", "noir"];
                if let Some(st) = obj.get("style").and_then(|v| v.as_str()).map(str::trim) {
                    if ALLOWED_STYLES.contains(&st) {
                        out.push(serde_json::json!({ "type": kind, "style": st }));
                    }
                }
            }
            "soundscape" => {
                const ALLOWED_CHANNELS: &[&str] = &["rain", "brown", "fire", "ocean", "all"];
                let ch = obj
                    .get("channel")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("rain");
                let en = obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                if ALLOWED_CHANNELS.contains(&ch) {
                    out.push(serde_json::json!({ "type": kind, "channel": ch, "enabled": en }));
                }
            }
            "widget" => {
                if let Some(id) = obj.get("id").and_then(|v| v.as_str()) {
                    if ALLOWED_WIDGETS.contains(&id) {
                        out.push(serde_json::json!({ "type": kind, "id": id }));
                    }
                }
            }
            "power" => {
                if let Some(act) = obj.get("action").and_then(|v| v.as_str()) {
                    if ALLOWED_POWER.contains(&act) {
                        out.push(serde_json::json!({ "type": kind, "action": act }));
                    }
                }
            }
            "copy_clipboard" => {
                if let Some(txt) = obj.get("text").and_then(|v| v.as_str()) {
                    if !txt.is_empty() {
                        let clipped: String = txt.chars().take(2000).collect();
                        out.push(serde_json::json!({ "type": kind, "text": clipped }));
                    }
                }
            }
            _ => {}
        }
    }
    out
}

fn parse_local_jarvis_reply(raw: &str) -> (String, String, Vec<serde_json::Value>) {
    let mut cleaned = raw.trim();
    if let Some(rest) = cleaned.strip_prefix("```") {
        let rest = rest
            .strip_prefix("json")
            .or_else(|| rest.strip_prefix("JSON"))
            .unwrap_or(rest)
            .trim_start();
        cleaned = rest.strip_suffix("```").unwrap_or(rest).trim();
    }
    let mut candidates = vec![cleaned];
    if let (Some(start), Some(end)) = (cleaned.find('{'), cleaned.rfind('}')) {
        if end > start {
            candidates.push(&cleaned[start..=end]);
        }
    }
    for cand in candidates {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(cand) {
            if let Some(reply) = val.get("reply").and_then(|v| v.as_str()).map(str::trim) {
                if !reply.is_empty() {
                    let speak = val
                        .get("speak")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or(reply);
                    let actions = sanitize_local_jarvis_actions(val.get("actions"));
                    return (reply.to_string(), speak.to_string(), actions);
                }
            }
        }
    }
    let fallback: String = cleaned.chars().take(500).collect();
    (fallback.clone(), fallback, Vec::new())
}

fn build_openai_messages(
    sys: &str,
    history: &[JarvisHistoryItem],
    message: &str,
) -> Vec<serde_json::Value> {
    let mut msgs = Vec::with_capacity(history.len() + 2);
    msgs.push(serde_json::json!({ "role": "system", "content": sys }));
    let start = history.len().saturating_sub(6);
    for h in &history[start..] {
        let role = if h.role == "assistant" { "assistant" } else { "user" };
        let content: String = h.content.trim().chars().take(600).collect();
        if !content.is_empty() {
            msgs.push(serde_json::json!({ "role": role, "content": content }));
        }
    }
    msgs.push(serde_json::json!({ "role": "user", "content": message }));
    msgs
}

async fn try_ollama_local_chat(
    sys: &str,
    history: &[JarvisHistoryItem],
    message: &str,
) -> Option<(String, String, Vec<serde_json::Value>)> {
    let probe_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_millis(350))
        .timeout(Duration::from_millis(1200))
        .build()
        .ok()?;
    let tags_resp = probe_client
        .get("http://127.0.0.1:11434/api/tags")
        .send()
        .await
        .ok()?;
    if !tags_resp.status().is_success() {
        return None;
    }
    let tags_val = tags_resp.json::<serde_json::Value>().await.ok()?;
    let model = tags_val
        .pointer("/models/0/name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();

    let chat_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_millis(400))
        .timeout(Duration::from_secs(20))
        .build()
        .ok()?;
    let payload = serde_json::json!({
        "model": model,
        "stream": false,
        "messages": build_openai_messages(sys, history, message),
        "options": { "temperature": 0.35 }
    });
    let resp = chat_client
        .post("http://127.0.0.1:11434/api/chat")
        .json(&payload)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<serde_json::Value>().await.ok()?;
    let content = val
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .map(str::trim)?;
    if content.is_empty() {
        return None;
    }
    Some(parse_local_jarvis_reply(content))
}

async fn try_local_key_chat(
    app: &AppHandle,
    message: &str,
    lang: &str,
    history: &[JarvisHistoryItem],
    context: &serde_json::Value,
) -> Option<(String, String, Vec<serde_json::Value>)> {
    let client = http_client().ok()?;
    let sys = build_local_jarvis_system_prompt(lang, context);
    let oai_messages = build_openai_messages(&sys, history, message);

    if let Some(key) = read_local_setting(app, "kiro-ai-key-groq") {
        let payload = serde_json::json!({
            "model": "llama-3.3-70b-versatile",
            "messages": oai_messages,
            "temperature": 0.35,
            "max_tokens": 380
        });
        if let Ok(resp) = client
            .post("https://api.groq.com/openai/v1/chat/completions")
            .header("Authorization", format!("Bearer {key}"))
            .json(&payload)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.pointer("/choices/0/message/content").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(parse_local_jarvis_reply(t));
                        }
                    }
                }
            }
        }
    }

    if let Some(key) = read_local_setting(app, "kiro-ai-key-gemini") {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={key}"
        );
        let start = history.len().saturating_sub(6);
        let mut contents: Vec<serde_json::Value> = history[start..]
            .iter()
            .filter_map(|h| {
                let txt: String = h.content.trim().chars().take(600).collect();
                if txt.is_empty() {
                    return None;
                }
                let role = if h.role == "assistant" { "model" } else { "user" };
                Some(serde_json::json!({ "role": role, "parts": [{ "text": txt }] }))
            })
            .collect();
        contents.push(serde_json::json!({ "role": "user", "parts": [{ "text": message }] }));
        let payload = serde_json::json!({
            "systemInstruction": { "parts": [{ "text": sys }] },
            "contents": contents,
            "generationConfig": { "temperature": 0.35, "maxOutputTokens": 380 }
        });
        if let Ok(resp) = client.post(url).json(&payload).send().await {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.pointer("/candidates/0/content/parts/0/text").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(parse_local_jarvis_reply(t));
                        }
                    }
                }
            }
        }
    }

    if let Some(key) = read_local_setting(app, "kiro-ai-key-openrouter") {
        let model = read_local_setting(app, "kiro-ai-model-openrouter")
            .unwrap_or_else(|| "openai/gpt-4o-mini".to_string());
        let payload = serde_json::json!({
            "model": model,
            "messages": oai_messages,
            "temperature": 0.35,
            "max_tokens": 380
        });
        if let Ok(resp) = client
            .post("https://openrouter.ai/api/v1/chat/completions")
            .header("Authorization", format!("Bearer {key}"))
            .header("HTTP-Referer", "https://kiro.app")
            .header("X-Title", "Kiro")
            .json(&payload)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.pointer("/choices/0/message/content").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(parse_local_jarvis_reply(t));
                        }
                    }
                }
            }
        }
    }

    if let Some(key) = read_local_setting(app, "kiro-ai-key-openai") {
        let payload = serde_json::json!({
            "model": "gpt-4o-mini",
            "messages": oai_messages,
            "temperature": 0.35,
            "max_tokens": 380
        });
        if let Ok(resp) = client
            .post("https://api.openai.com/v1/chat/completions")
            .header("Authorization", format!("Bearer {key}"))
            .json(&payload)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(t) = val.pointer("/choices/0/message/content").and_then(|v| v.as_str()).map(str::trim) {
                        if !t.is_empty() {
                            return Some(parse_local_jarvis_reply(t));
                        }
                    }
                }
            }
        }
    }

    // 5. Local Ollama fallback (zero idle overhead; 350 ms probe only when cloud & BYOK fail)
    try_ollama_local_chat(&sys, history, message).await
}

// ---------------------------------------------------------------------------
// Session Token Helper
// ---------------------------------------------------------------------------

async fn ensure_session_token(app: &AppHandle, lang: Option<&str>) -> Result<String, String> {
    {
        if let Ok(rt) = runtime().lock() {
            if let (Some(tok), Some(at)) = (rt.token.as_ref(), rt.token_obtained_at) {
                if at.elapsed() < Duration::from_secs(900 - TOKEN_REFRESH_MARGIN_SECS) {
                    return Ok(tok.clone());
                }
            }
        }
    }
    let info = request_session(app, lang).await?;
    if info.expired {
        return Err("trial_expired".to_string());
    }
    runtime()
        .lock()
        .ok()
        .and_then(|rt| rt.token.clone())
        .ok_or_else(|| "session_missing".to_string())
}

async fn request_session(app: &AppHandle, lang: Option<&str>) -> Result<JarvisSessionInfo, String> {
    let client = http_client()?;
    let device_hash = device_fingerprint_hash();
    let license_key = crate::commands::find_lifetime_license_key(app);

    let mut payload = serde_json::json!({
        "deviceHash": device_hash,
        "lang": lang.unwrap_or("tr"),
    });
    if let Some(key) = license_key {
        payload["licenseKey"] = serde_json::Value::String(key);
    }

    let resp = client
        .post(format!("{DROP_WORKER_BASE}/v1/jarvis/session"))
        .json(&payload)
        .send()
        .await
        .map_err(|_| "network_error".to_string())?;

    let status = resp.status().as_u16();
    let data = resp
        .json::<WorkerSessionReply>()
        .await
        .map_err(|_| "invalid_response".to_string())?;

    if status == 402 || data.error.as_deref() == Some("trial_expired") {
        if let Ok(mut rt) = runtime().lock() {
            rt.token = None;
            rt.token_obtained_at = None;
            rt.tier = "trial".to_string();
        }
        return Ok(JarvisSessionInfo {
            tier: "trial".to_string(),
            unlimited: false,
            used_sec: data.used_sec,
            limit_sec: data.limit_sec.or(Some(3600)),
            remaining_sec: Some(0),
            reset_at: data.reset_at,
            expired: true,
        });
    }

    if status >= 400 {
        return Err(data.error.unwrap_or_else(|| format!("http_{status}")));
    }

    if let Ok(mut rt) = runtime().lock() {
        rt.token = data.token;
        rt.token_obtained_at = Some(Instant::now());
        rt.tier = if data.tier.is_empty() {
            "trial".to_string()
        } else {
            data.tier.clone()
        };
    }

    Ok(JarvisSessionInfo {
        tier: if data.tier.is_empty() {
            "trial".to_string()
        } else {
            data.tier
        },
        unlimited: data.unlimited,
        used_sec: data.used_sec,
        limit_sec: data.limit_sec,
        remaining_sec: data.remaining_sec,
        reset_at: data.reset_at,
        expired: false,
    })
}

// ---------------------------------------------------------------------------
// Tauri Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn jarvis_init_session(
    app: AppHandle,
    lang: Option<String>,
) -> Result<JarvisSessionInfo, String> {
    let info = request_session(&app, lang.as_deref()).await?;
    if !info.expired {
        let _ = ensure_edge_tts_actor();
    }
    Ok(info)
}

#[tauri::command]
pub fn jarvis_stt_status(app: AppHandle) -> bool {
    #[cfg(not(kiro_windows))]
    {
        let _ = app;
        return true;
    }
    #[cfg(kiro_windows)]
    {
        stt_paths(&app).is_some()
    }
}

#[tauri::command]
pub async fn jarvis_prepare_stt(app: AppHandle) -> Result<(), String> {
    #[cfg(not(kiro_windows))]
    {
        let _ = app;
        return Ok(());
    }
    #[cfg(kiro_windows)]
    {
        let _ = ensure_whisper_ready(&app).await?;
        Ok(())
    }
}

#[tauri::command]
pub fn jarvis_mic_start(app: AppHandle) -> Result<(), String> {
    #[cfg(not(kiro_windows))]
    {
        let _ = app;
        return Err("mic_unsupported_platform".to_string());
    }

    #[cfg(kiro_windows)]
    {
        let mut rt = runtime().lock().map_err(|_| "lock_error".to_string())?;
        if let Some(mut existing) = rt.recorder.take() {
            existing.cancel();
        }
        let stop = Arc::new(AtomicBool::new(false));
        let stop_thread = Arc::clone(&stop);
        let app_clone = app.clone();
        let join = std::thread::Builder::new()
            .name("kiro-jarvis-mic".into())
            .spawn(move || run_wasapi_mic_capture(app_clone, stop_thread))
            .map_err(|e| format!("mic_spawn_failed: {e}"))?;
        rt.recorder = Some(MicRecorderHandle {
            stop,
            join: Some(join),
        });
        Ok(())
    }
}

#[tauri::command]
pub fn jarvis_mic_cancel() -> Result<(), String> {
    let mut rt = runtime().lock().map_err(|_| "lock_error".to_string())?;
    if let Some(mut rec) = rt.recorder.take() {
        rec.cancel();
    }
    Ok(())
}

#[tauri::command]
pub async fn jarvis_mic_stop_and_transcribe(
    app: AppHandle,
    lang: Option<String>,
) -> Result<JarvisTranscribeReply, String> {
    let recorder = {
        let mut rt = runtime().lock().map_err(|_| "lock_error".to_string())?;
        rt.recorder.take()
    };
    let mut recorder = recorder.ok_or_else(|| "mic_not_recording".to_string())?;
    let wav = tokio::task::spawn_blocking(move || recorder.finish())
        .await
        .map_err(|_| "mic_join_failed".to_string())??;

    if wav.len() < MIN_WAV_BYTES {
        return Err("audio_too_short".to_string());
    }

    let lang_q = lang.as_deref().unwrap_or("tr").to_string();
    let app_tok = app.clone();
    let lang_tok = lang.clone();
    let token_task = tauri::async_runtime::spawn(async move {
        ensure_session_token(&app_tok, lang_tok.as_deref()).await
    });

    // 0. Fast-path: Groq whisper-large-v3-turbo (3.5s timeout) when user has a Groq key
    if let Some(text) = try_groq_fast_transcribe(&app, &wav).await {
        let _ = token_task
            .await
            .map_err(|_| "session_task_failed".to_string())??;
        let detected = detect_text_lang(&text, &lang_q).to_string();
        return Ok(JarvisTranscribeReply {
            text,
            language: detected,
            quota: None,
        });
    }

    // 1. Primary on Windows: local open-source whisper.cpp small-q5_1 (auto-detect TR/EN, <2s)
    #[cfg(kiro_windows)]
    if let Some((exe, model)) = stt_paths(&app) {
        let wav_bg = wav.clone();
        let lang_bg = lang_q.clone();
        if let Ok(Ok((text, detected_lang))) = tokio::task::spawn_blocking(move || {
            transcribe_with_whisper_cpp(&exe, &model, &wav_bg, &lang_bg)
        })
        .await
        {
            let _ = token_task
                .await
                .map_err(|_| "session_task_failed".to_string())??;
            return Ok(JarvisTranscribeReply {
                text,
                language: detected_lang,
                quota: None,
            });
        }
    }

    let token = token_task
        .await
        .map_err(|_| "session_task_failed".to_string())??;

    // 2. Fallback: server Worker STT -> local provider API keys
    let client = http_client()?;
    let resp = client
        .post(format!("{DROP_WORKER_BASE}/v1/jarvis/transcribe?lang={lang_q}"))
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "audio/wav")
        .body(wav.clone())
        .send()
        .await
        .map_err(|_| "network_error".to_string())?;

    let status = resp.status().as_u16();
    if status == 402 {
        let _ = app.emit("jarvis-trial-expired", ());
        return Err("trial_expired".to_string());
    }
    if status == 401 {
        if let Ok(mut rt) = runtime().lock() {
            rt.token = None;
            rt.token_obtained_at = None;
        }
        return Err("session_expired".to_string());
    }
    if status == 503 {
        if let Some(text) = try_local_key_transcribe(&app, wav, &lang_q).await {
            let detected = detect_text_lang(&text, &lang_q).to_string();
            return Ok(JarvisTranscribeReply {
                text,
                language: detected,
                quota: None,
            });
        }
        return Err("stt_busy".to_string());
    }
    if status >= 400 {
        return Err(format!("stt_http_{status}"));
    }

    let data = resp
        .json::<WorkerTranscribeReply>()
        .await
        .map_err(|_| "invalid_response".to_string())?;

    let detected = detect_text_lang(&data.text, if data.language.is_empty() { &lang_q } else { &data.language }).to_string();
    Ok(JarvisTranscribeReply {
        text: data.text,
        language: detected,
        quota: data.quota,
    })
}

fn extract_first_number(s: &str) -> Option<i64> {
    let mut digits = String::new();
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            digits.push(ch);
        } else if !digits.is_empty() {
            break;
        }
    }
    digits.parse::<i64>().ok()
}

fn try_local_jarvis_command(
    message: &str,
    lang: &str,
    context: &serde_json::Value,
) -> Option<(String, String, Vec<serde_json::Value>)> {
    let q = normalize_tr_ascii(message);
    if q.is_empty() || q.len() > 54 {
        return None;
    }
    let is_tr = !lang.to_ascii_lowercase().starts_with("en");
    let has_q = message.contains('?');

    // System status fast summary
    if matches!(
        q.as_str(),
        "sistem durumu" | "sistem" | "system status" | "status" | "cpu kac" | "ram kac"
    ) || (has_q && (q.contains("sistem durum") || q.contains("system status")))
    {
        let cpu = context.get("cpu").and_then(|v| v.as_f64()).map(|n| n.round() as i64);
        let ram = context.get("ram").and_then(|v| v.as_f64()).map(|n| n.round() as i64);
        let bat = context.get("battery").and_then(|v| v.as_f64()).map(|n| n.round() as i64);
        let reply = if is_tr {
            let mut parts = Vec::new();
            if let Some(c) = cpu { parts.push(format!("CPU %{c}")); }
            if let Some(r) = ram { parts.push(format!("RAM %{r}")); }
            if let Some(b) = bat { parts.push(format!("Pil %{b}")); }
            if parts.is_empty() {
                "Tüm sistemler çevrimiçi, efendim.".to_string()
            } else {
                format!("Sistemler stabil, efendim: {}.", parts.join(", "))
            }
        } else {
            let mut parts = Vec::new();
            if let Some(c) = cpu { parts.push(format!("CPU {c}%")); }
            if let Some(r) = ram { parts.push(format!("RAM {r}%")); }
            if let Some(b) = bat { parts.push(format!("Battery {b}%")); }
            if parts.is_empty() {
                "All systems are online, sir.".to_string()
            } else {
                format!("Systems nominal, sir: {}.", parts.join(", "))
            }
        };
        return Some((reply.clone(), reply, Vec::new()));
    }

    if has_q {
        return None;
    }

    // Volume percent
    if (q.contains("ses") || q.contains("volume")) && (q.contains("yap") || q.contains("set") || q.contains("yuzde") || q.contains('%') || q.starts_with("volume ")) {
        if let Some(n) = extract_first_number(&q) {
            let v = n.clamp(0, 100);
            let r = if is_tr {
                format!("Sesi yüzde {v} olarak ayarladım, efendim.")
            } else {
                format!("Volume set to {v} percent, sir.")
            };
            return Some((r.clone(), r, vec![serde_json::json!({ "type": "set_volume", "value": v })]));
        }
    }

    // Mute / Unmute
    if matches!(q.as_str(), "sessiz" | "sessize al" | "sesi kapat" | "mute") {
        let r = if is_tr { "Ses kapatıldı, efendim." } else { "Audio muted, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "mute", "muted": true })]));
    }
    if matches!(q.as_str(), "sesi ac" | "unmute") {
        let r = if is_tr { "Ses açıldı, efendim." } else { "Audio unmuted, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "mute", "muted": false })]));
    }

    // Brightness percent
    if q.contains("parlak") || q.contains("brightness") {
        if let Some(n) = extract_first_number(&q) {
            let v = n.clamp(0, 100);
            let r = if is_tr {
                format!("Parlaklık yüzde {v} oldu, efendim.")
            } else {
                format!("Brightness set to {v} percent, sir.")
            };
            return Some((r.clone(), r, vec![serde_json::json!({ "type": "set_brightness", "value": v })]));
        }
    }

    // Media
    if matches!(q.as_str(), "muzigi durdur" | "durdur" | "duraklat" | "oynat" | "devam et" | "pause music" | "play music" | "pause" | "play" | "play pause") {
        let r = if is_tr { "Medya durumu değiştirildi, efendim." } else { "Playback toggled, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "media", "cmd": "play_pause" })]));
    }
    if matches!(q.as_str(), "sonraki" | "sonraki sarki" | "sonraki parca" | "next" | "next track" | "next song") {
        let r = if is_tr { "Sonraki parçaya geçiyorum, efendim." } else { "Skipping to the next track, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "media", "cmd": "next" })]));
    }
    if matches!(q.as_str(), "onceki" | "onceki sarki" | "onceki parca" | "previous" | "previous track" | "prev song") {
        let r = if is_tr { "Önceki parçaya dönüyorum, efendim." } else { "Returning to the previous track, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "media", "cmd": "previous" })]));
    }

    // Timer
    if q.contains("sayac") || q.contains("timer") {
        if let Some(n) = extract_first_number(&q) {
            if n > 0 {
                let sec = if q.contains("sn") || q.contains("saniye") || q.contains("sec") {
                    n.clamp(5, 86400)
                } else if q.contains("saat") || q.contains("hour") {
                    (n * 3600).clamp(5, 86400)
                } else {
                    (n * 60).clamp(5, 86400)
                };
                let r = if is_tr {
                    format!("{n} birimlik sayaç başlatıldı, efendim.")
                } else {
                    format!("Timer started for {sec} seconds, sir.")
                };
                return Some((r.clone(), r, vec![serde_json::json!({ "type": "timer", "seconds": sec })]));
            }
        }
    }

    // Soundscape / Kiro Atmosfer
    if q.contains("atmosfer") || q.contains("yagmur sesi") || q.contains("rain sound") || q.contains("somine sesi") || q.contains("fire sound") || q.contains("okyanus sesi") || q.contains("ocean sound") || q.contains("brown noise") {
        if q.contains("kapat") || q.contains("durdur") || q.contains("stop") || q.contains("off") {
            let r = if is_tr { "Kiro Atmosfer durduruldu, efendim." } else { "Kiro Atmosphere stopped, sir." };
            return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "soundscape", "channel": "all", "enabled": false })]));
        }
        let ch = if q.contains("yagmur") || q.contains("rain") {
            "rain"
        } else if q.contains("somine") || q.contains("fire") {
            "fire"
        } else if q.contains("okyanus") || q.contains("ocean") {
            "ocean"
        } else {
            "brown"
        };
        let r = if is_tr { "Kiro Atmosfer açılıyor, efendim." } else { "Starting Kiro Atmosphere, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "soundscape", "channel": ch, "enabled": true })]));
    }

    // Quick windows & surfaces
    if matches!(q.as_str(), "masaustu" | "masaustunu goster" | "show desktop") {
        let r = if is_tr { "Masaüstünü gösteriyorum, efendim." } else { "Showing desktop, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "show_desktop" })]));
    }
    if matches!(q.as_str(), "ayarlar" | "ayarlari ac" | "open settings") {
        let r = if is_tr { "Ayarları açıyorum, efendim." } else { "Opening settings, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_settings" })]));
    }
    if matches!(q.as_str(), "not defteri" | "not defterini ac" | "open notepad") {
        let r = if is_tr { "Not defteri açılıyor, efendim." } else { "Opening notepad, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_notepad" })]));
    }
    if matches!(q.as_str(), "takvim" | "takvimi ac" | "open calendar") {
        let r = if is_tr { "Takvim açılıyor, efendim." } else { "Opening calendar, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_calendar" })]));
    }
    if matches!(q.as_str(), "sarki sozleri" | "tam ekran sozler" | "open lyrics") {
        let r = if is_tr { "Tam ekran sözler açılıyor, efendim." } else { "Opening fullscreen lyrics, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_lyrics" })]));
    }
    if matches!(q.as_str(), "pdf" | "pdf donustur" | "pdf cevir") {
        let r = if is_tr { "Dosya ve PDF rafı açılıyor, efendim." } else { "Opening files and PDF converter, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_drop" })]));
    }
    if matches!(q.as_str(), "kiro drop" | "open drop" | "phone drop" | "telefona aktar") {
        let r = if is_tr { "Kiro Drop açılıyor, efendim." } else { "Opening Kiro Drop, sir." };
        return Some((r.to_string(), r.to_string(), vec![serde_json::json!({ "type": "open_phone_drop" })]));
    }

    // Open built-in apps
    if q.ends_with(" ac") || q.ends_with(" gir") || q.starts_with("open ") || q.starts_with("launch ") {
        let target = q
            .trim_start_matches("open ")
            .trim_start_matches("launch ")
            .trim_end_matches(" ac")
            .trim_end_matches(" gir")
            .trim();
        if let Some((label, _)) = resolve_jarvis_target(target) {
            let r = if is_tr {
                format!("{label} açılıyor, efendim.")
            } else {
                format!("Opening {label}, sir.")
            };
            return Some((r.clone(), r, vec![serde_json::json!({ "type": "open_app", "query": target })]));
        }
    }

    // Close safe apps
    if q.ends_with(" kapat") || q.starts_with("close ") {
        let target = q.trim_start_matches("close ").trim_end_matches(" kapat").trim();
        if let Some((label, _)) = resolve_close_app_image(target) {
            let r = if is_tr {
                format!("{label} kapatılıyor, efendim.")
            } else {
                format!("Closing {label}, sir.")
            };
            return Some((r.clone(), r, vec![serde_json::json!({ "type": "close_app", "query": target })]));
        }
    }

    None
}

#[tauri::command]
pub async fn jarvis_send_turn(
    app: AppHandle,
    message: String,
    lang: Option<String>,
    history: Vec<JarvisHistoryItem>,
    context: serde_json::Value,
) -> Result<JarvisTurnReply, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("empty_message".to_string());
    }
    let token = ensure_session_token(&app, lang.as_deref()).await?;
    let eff_lang = lang.as_deref().unwrap_or("tr");

    // Local <15ms fast-path for deterministic PC commands (only after valid session token).
    if let Some((reply, speak, actions)) = try_local_jarvis_command(trimmed, eff_lang, &context) {
        let is_trial = runtime().lock().ok().is_some_and(|rt| rt.tier == "trial");
        if is_trial {
            let app_bg = app.clone();
            let lang_bg = eff_lang.to_string();
            tauri::async_runtime::spawn(async move {
                let _ = request_session(&app_bg, Some(&lang_bg)).await;
            });
        }
        return Ok(JarvisTurnReply {
            reply,
            speak,
            actions,
            source: "local-fast".to_string(),
            ai_busy: false,
            quota: None,
        });
    }

    let client = http_client()?;
    let payload = serde_json::json!({
        "message": trimmed,
        "lang": eff_lang,
        "history": history,
        "context": context,
    });

    let resp = client
        .post(format!("{DROP_WORKER_BASE}/v1/jarvis/turn"))
        .header("Authorization", format!("Bearer {token}"))
        .json(&payload)
        .send()
        .await
        .map_err(|_| "network_error".to_string())?;

    let status = resp.status().as_u16();
    if status == 402 {
        let _ = app.emit("jarvis-trial-expired", ());
        return Err("trial_expired".to_string());
    }
    if status == 401 {
        if let Ok(mut rt) = runtime().lock() {
            rt.token = None;
            rt.token_obtained_at = None;
        }
        return Err("session_expired".to_string());
    }
    if status >= 400 {
        return Err(format!("turn_http_{status}"));
    }

    let data = resp
        .json::<WorkerTurnReply>()
        .await
        .map_err(|_| "invalid_response".to_string())?;

    if data.ai_busy {
        if let Some((reply, speak, actions)) =
            try_local_key_chat(&app, trimmed, lang.as_deref().unwrap_or("tr"), &history, &context).await
        {
            return Ok(JarvisTurnReply {
                reply,
                speak,
                actions,
                source: "local-ai".to_string(),
                ai_busy: false,
                quota: data.quota,
            });
        }
    }

    Ok(JarvisTurnReply {
        reply: data.reply,
        speak: data.speak,
        actions: data.actions,
        source: data.source,
        ai_busy: data.ai_busy,
        quota: data.quota,
    })
}

#[tauri::command]
pub async fn jarvis_tts(
    app: AppHandle,
    text: String,
    lang: Option<String>,
    voice: Option<String>,
) -> Result<JarvisTtsAudio, String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Ok(JarvisTtsAudio {
            mime: String::new(),
            data_b64: String::new(),
        });
    }
    let lang_str = lang.unwrap_or_else(|| "tr".to_string());
    let persona = voice.unwrap_or_else(|| "andrew".to_string());
    let cache_key = format!("{persona}|{lang_str}|{trimmed}");

    if let Ok(mut rt) = runtime().lock() {
        if let Some(pos) = rt.tts_cache.iter().position(|(k, _)| k == &cache_key) {
            if let Some(entry) = rt.tts_cache.remove(pos) {
                let hit = entry.1.clone();
                rt.tts_cache.push_back(entry);
                return Ok(hit);
            }
        }
    }

    let store_cache = |audio: &JarvisTtsAudio| {
        if audio.data_b64.is_empty() {
            return;
        }
        if let Ok(mut rt) = runtime().lock() {
            rt.tts_cache.retain(|(k, _)| k != &cache_key);
            if rt.tts_cache.len() >= TTS_CACHE_MAX {
                rt.tts_cache.pop_front();
            }
            rt.tts_cache.push_back((cache_key.clone(), audio.clone()));
        }
    };

    // 1. Primary: multilingual neural Edge TTS at 96kbps (fallback 48kbps + retry).
    if let Ok(mp3) = synthesize_edge_neural_mp3(&trimmed, &lang_str, &persona).await {
        let out = JarvisTtsAudio {
            mime: "audio/mpeg".to_string(),
            data_b64: BASE64_STD.encode(mp3),
        };
        store_cache(&out);
        return Ok(out);
    }

    // 2. High-quality cloud fallback when user has an OpenAI API key.
    if let Some(mp3) = try_openai_tts_mp3(&app, &trimmed, &persona).await {
        let out = JarvisTtsAudio {
            mime: "audio/mpeg".to_string(),
            data_b64: BASE64_STD.encode(mp3),
        };
        store_cache(&out);
        return Ok(out);
    }

    // 3. Offline fallback: Windows OneCore TTS with normalized bilingual text.
    let eff_lang = detect_text_lang(&trimmed, &lang_str).to_string();
    let text_bg = prepare_text_for_tts(&trimmed, &eff_lang);
    match tokio::task::spawn_blocking(move || synthesize_windows_tts_wav(&text_bg, &eff_lang)).await {
        Ok(Ok(wav)) if !wav.is_empty() => {
            let out = JarvisTtsAudio {
                mime: "audio/wav".to_string(),
                data_b64: BASE64_STD.encode(wav),
            };
            store_cache(&out);
            Ok(out)
        }
        Ok(Err(e)) => {
            crate::diagnostics::log(&format!("jarvis windows_tts failed: {e}"));
            Ok(JarvisTtsAudio {
                mime: String::new(),
                data_b64: String::new(),
            })
        }
        Err(e) => {
            crate::diagnostics::log(&format!("jarvis windows_tts task failed: {e}"));
            Ok(JarvisTtsAudio {
                mime: String::new(),
                data_b64: String::new(),
            })
        }
        _ => Ok(JarvisTtsAudio {
            mime: String::new(),
            data_b64: String::new(),
        }),
    }
}

#[tauri::command]
pub fn jarvis_reset_session() -> Result<(), String> {
    let mut rt = runtime().lock().map_err(|_| "lock_error".to_string())?;
    if let Some(mut rec) = rt.recorder.take() {
        rec.cancel();
    }
    rt.token = None;
    rt.token_obtained_at = None;
    rt.tts_cache.clear();
    drop(rt);
    shutdown_edge_tts_actor();
    Ok(())
}

// ---------------------------------------------------------------------------
// Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_standard_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[test]
    fn encode_wav_produces_valid_riff_header() {
        let samples = vec![0i16, 1000, -1000, 32767, -32768];
        let wav = encode_wav_i16_mono(&samples, 16_000);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        let rate = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]);
        assert_eq!(rate, 16_000);
    }

    #[test]
    fn downsample_stereo_48k_to_mono_16k() {
        let src: Vec<f32> = (0..480).map(|i| (i as f32 / 480.0).sin()).collect();
        let out = mix_and_resample_to_16k(&src, 48_000);
        assert_eq!(out.len(), 160);
    }

    #[test]
    fn device_fingerprint_is_64_hex() {
        let fp1 = device_fingerprint_hash();
        let fp2 = device_fingerprint_hash();
        assert_eq!(fp1.len(), 64);
        assert_eq!(fp1, fp2);
        assert!(fp1.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn normalize_pcm_boosts_quiet_mic() {
        let mut samples = vec![0.0, 0.05, -0.05, 0.1];
        normalize_pcm_peak(&mut samples);
        let max_after = samples.iter().map(|s| s.abs()).fold(0.0f32, f32::max);
        assert!(max_after > 0.7, "Expected boost, got {max_after}");
    }

    #[test]
    fn resolve_close_app_and_folder_safety() {
        assert_eq!(resolve_close_app_image("chrome"), Some(("Chrome", "chrome.exe")));
        assert_eq!(resolve_close_app_image("spotify"), Some(("Spotify", "Spotify.exe")));
        assert_eq!(resolve_close_app_image("explorer"), None);
        assert_eq!(resolve_close_app_image("kiro"), None);
        assert_eq!(resolve_close_app_image("svchost"), None);
        assert!(resolve_user_folder("indirilenler").is_some());
        assert!(resolve_user_folder("downloads").is_some());
        assert!(resolve_user_folder("kiro_drop").is_some());
        assert!(resolve_user_folder("unknown-folder").is_none());
    }

    #[test]
    fn resolve_jarvis_target_matches_builtins() {
        assert_eq!(
            resolve_jarvis_target("kamera"),
            Some(("Kamera", "microsoft.windows.camera:"))
        );
        assert_eq!(
            resolve_jarvis_target("hesap makinesi"),
            Some(("Hesap Makinesi", "calc.exe"))
        );
        assert_eq!(
            resolve_jarvis_target("ekran goruntusu"),
            Some(("Ekran Alıntısı", "ms-screenclip:"))
        );
        assert_eq!(
            resolve_jarvis_target("bilinmeyen-uygulama-xyz"),
            None
        );
    }

    #[test]
    fn parse_local_jarvis_reply_extracts_actions() {
        let raw = "```json\n{\"reply\":\"Kamera açılıyor.\",\"speak\":\"Kamera açılıyor.\",\"actions\":[{\"type\":\"open_app\",\"query\":\"kamera\"},{\"type\":\"bogus\"}]}\n```";
        let (reply, speak, actions) = parse_local_jarvis_reply(raw);
        assert_eq!(reply, "Kamera açılıyor.");
        assert_eq!(speak, "Kamera açılıyor.");
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0]["type"], "open_app");
        assert_eq!(actions[0]["query"], "kamera");
    }

    #[test]
    fn detect_text_lang_splits_tr_and_en() {
        assert_eq!(detect_text_lang("Kamera uygulamasına gir", "en"), "tr");
        assert_eq!(detect_text_lang("Sesi yüzde 50 yap", "en"), "tr");
        assert_eq!(detect_text_lang("Open camera and set volume to 40", "tr"), "en");
        assert_eq!(detect_text_lang("All systems are online, sir.", "tr"), "en");
        assert_eq!(detect_text_lang("Spotify", "en"), "en");
        assert_eq!(detect_text_lang("Spotify", "tr"), "tr");
    }

    #[test]
    fn prepare_text_for_tts_normalizes_and_escapes() {
        let tr = prepare_text_for_tts("J.A.R.V.I.S. **CPU** %45, 5 dk **DND** 22°C [Kiro](https://kiro.app)", "tr");
        assert!(tr.contains("Jarvis"), "got: {tr}");
        assert!(tr.contains("işlemci"), "got: {tr}");
        assert!(tr.contains("yüzde 45"), "got: {tr}");
        assert!(tr.contains("5 dakika"), "got: {tr}");
        assert!(tr.contains("rahatsız etmeyin"), "got: {tr}");
        assert!(tr.contains("derece"), "got: {tr}");
        assert!(!tr.contains("https://"), "got: {tr}");
        assert!(!tr.contains('*'), "got: {tr}");

        let en = prepare_text_for_tts("Volume 50% and DND 21°C", "en");
        assert!(en.contains("50 percent"), "got: {en}");
        assert!(en.contains("Do Not Disturb"), "got: {en}");
        assert!(en.contains("degrees"), "got: {en}");

        assert_eq!(escape_ssml_xml("Arc & Mind <50>"), "Arc &amp; Mind &lt;50&gt;");
    }

    #[test]
    fn dsp_highpass_trim_and_antialiased_resample() {
        let mut dc = vec![0.5f32; 1600];
        highpass_dc_filter(&mut dc, 16_000);
        assert!(dc.last().copied().unwrap().abs() < 0.05, "DC offset should decay");

        let mut padded = vec![0.0f32; 16_000];
        for s in &mut padded[6_000..9_000] {
            *s = 0.25;
        }
        let trimmed = trim_silence_margins(&padded, 16_000);
        assert!(trimmed.len() < padded.len(), "Expected silence margins to be trimmed");
        assert!(trimmed.len() >= 3_000, "Expected active segment preserved");

        let src: Vec<f32> = (0..480).map(|i| (i as f32 / 12.0).sin() * 0.5).collect();
        let down = resample_antialiased_to_16k(&src, 48_000);
        assert_eq!(down.len(), 160);
    }

    #[test]
    fn edge_neural_tts_produces_valid_mp3() {
        let mp3_tr = tauri::async_runtime::block_on(synthesize_edge_neural_mp3(
            "Merhaba efendim, Arc & Mind sistemleri %50 CPU ile çevrimiçi.",
            "tr",
            "andrew",
        ))
        .expect("Edge Neural TTS AndrewMultilingualNeural TR should succeed");
        assert!(mp3_tr.len() > 1000, "TR MP3 unexpectedly short: {}", mp3_tr.len());

        let mp3_en = tauri::async_runtime::block_on(synthesize_edge_neural_mp3(
            "All systems are online, sir. CPU is at 50%.",
            "en",
            "classic",
        ))
        .expect("Edge Neural TTS OliverNeural EN should succeed");
        assert!(mp3_en.len() > 1000, "EN MP3 unexpectedly short: {}", mp3_en.len());
    }

    #[cfg(kiro_windows)]
    #[test]
    fn windows_tts_produces_valid_wav() {
        let wav = synthesize_windows_tts_wav("Merhaba efendim.", "tr").expect("WinRT TTS should succeed");
        assert!(wav.len() > 1000, "WAV unexpectedly short: {}", wav.len());
        assert_eq!(&wav[0..4], b"RIFF");
    }
}
