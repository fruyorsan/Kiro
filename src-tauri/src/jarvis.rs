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
const VAD_SILENCE_STOP: Duration = Duration::from_millis(1800);
const TOKEN_REFRESH_MARGIN_SECS: u64 = 60;

const WHISPER_BIN_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
const WHISPER_MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin";
const WHISPER_MODEL_FILE: &str = "ggml-base-q5_1.bin";

static STT_SETUP_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

static JARVIS_HTTP: OnceLock<reqwest::Client> = OnceLock::new();
static JARVIS_STATE: OnceLock<Mutex<JarvisRuntime>> = OnceLock::new();

#[derive(Default)]
struct JarvisRuntime {
    token: Option<String>,
    token_obtained_at: Option<Instant>,
    tier: String,
    recorder: Option<MicRecorderHandle>,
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

fn mix_and_resample_to_16k(
    mono_samples: &[f32],
    src_rate: u32,
) -> Vec<i16> {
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
    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = src_pos.floor() as usize;
        let frac = (src_pos - idx as f64) as f32;
        let s0 = mono_samples[idx.min(mono_samples.len() - 1)];
        let s1 = mono_samples[(idx + 1).min(mono_samples.len() - 1)];
        let val = s0 + (s1 - s0) * frac;
        out.push((val.clamp(-1.0, 1.0) * 32767.0) as i16);
    }
    out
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
        let mut last_emit = Instant::now() - Duration::from_millis(100);
        let mut heard_speech = false;
        let mut silence_since: Option<Instant> = None;
        let mut mono_f32: Vec<f32> = Vec::with_capacity(sample_rate as usize * 6);
        let frame_bytes = channels * bytes_per_sample;
        let max_mono_samples = sample_rate as usize * (MAX_RECORD_SECS as usize + 1);

        while !stop.load(Ordering::Relaxed) && !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            if started_at.elapsed() >= Duration::from_secs(MAX_RECORD_SECS) {
                stop.store(true, Ordering::Relaxed);
                let _ = app.emit("jarvis-mic-autostop", ());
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
                let level = (rms * 5.2).clamp(0.0, 1.0);
                if last_emit.elapsed() >= Duration::from_millis(40) {
                    last_emit = Instant::now();
                    let _ = app.emit("jarvis-mic-level", level);
                }
                if rms >= VAD_THRESHOLD {
                    heard_speech = true;
                    silence_since = None;
                } else if heard_speech {
                    let s = silence_since.get_or_insert_with(Instant::now);
                    if s.elapsed() >= VAD_SILENCE_STOP {
                        stop.store(true, Ordering::Relaxed);
                        let _ = app.emit("jarvis-mic-autostop", ());
                        break;
                    }
                }
            }
        }

        let _ = audio_client.Stop();
        normalize_pcm_peak(&mut mono_f32);
        let pcm16 = mix_and_resample_to_16k(&mono_f32, sample_rate);
        Ok(encode_wav_i16_mono(&pcm16, TARGET_SAMPLE_RATE))
    }
}

// ---------------------------------------------------------------------------
// Studio Neural TTS (open-source msedge-tts: AhmetNeural TR / RyanNeural EN)
// ---------------------------------------------------------------------------

async fn synthesize_edge_neural_mp3(text: &str, lang: &str) -> Result<Vec<u8>, String> {
    use msedge_tts::tts::client::tokio_runtime::connect_async;
    use msedge_tts::tts::SpeechConfig;

    static RUSTLS_INIT: std::sync::Once = std::sync::Once::new();
    RUSTLS_INIT.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });

    let voice_name = if lang.to_ascii_lowercase().starts_with("en") {
        "Microsoft Server Speech Text to Speech Voice (en-GB, RyanNeural)"
    } else {
        "Microsoft Server Speech Text to Speech Voice (tr-TR, AhmetNeural)"
    };
    let formats = [
        "audio-24khz-96kbitrate-mono-mp3",
        "audio-24khz-48kbitrate-mono-mp3",
    ];
    let mut last_err = String::from("edge_tts_failed");
    for audio_format in formats {
        let config = SpeechConfig {
            voice_name: voice_name.to_string(),
            audio_format: audio_format.to_string(),
            pitch: -4,
            rate: -3,
            volume: 0,
        };
        let mut client = match connect_async().await {
            Ok(c) => c,
            Err(e) => {
                last_err = format!("edge_tts_connect: {e}");
                continue;
            }
        };
        match client.synthesize(text, &config).await {
            Ok(output) if output.audio_bytes.len() >= 100 => return Ok(output.audio_bytes),
            Ok(_) => last_err = "edge_tts_empty".to_string(),
            Err(e) => last_err = format!("edge_tts_synth: {e}"),
        }
    }
    Err(last_err)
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

    let _ = app.emit("jarvis-stt-progress", "ready");
    stt_paths(app).ok_or_else(|| "stt_missing_after_setup".to_string())
}

fn transcribe_with_whisper_cpp(exe: &Path, model: &Path, wav: &[u8], lang: &str) -> Result<String, String> {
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

    let wlang = if lang.to_ascii_lowercase().starts_with("en") {
        "en"
    } else {
        "tr"
    };
    let mut cmd = std::process::Command::new(exe);
    cmd.args(["-m"])
        .arg(model)
        .args(["-f"])
        .arg(&tmp)
        .args(["-l", wlang, "--no-timestamps", "-nt", "-t", "4"]);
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
    Ok(cleaned)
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

fn build_wav_multipart(wav: &[u8], model: &str, lang: &str) -> (String, Vec<u8>) {
    let boundary = "----KiroJarvisBoundary7f9c2a";
    let mut body: Vec<u8> = Vec::with_capacity(wav.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n").as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n{lang}\r\n").as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    body.extend_from_slice(wav);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

async fn try_local_key_transcribe(app: &AppHandle, wav: Vec<u8>, lang: &str) -> Option<String> {
    let client = http_client().ok()?;

    // 1. Groq Whisper Turbo
    if let Some(key) = read_local_setting(app, "kiro-ai-key-groq") {
        let (ct, body) = build_wav_multipart(&wav, "whisper-large-v3-turbo", lang);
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
                    { "text": "Transcribe the spoken audio verbatim. Output ONLY the transcript text." },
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
                            "text": "Transcribe the spoken audio verbatim. Output ONLY the transcript text with no quotes or explanation."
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

    // 4. OpenAI Whisper
    if let Some(key) = read_local_setting(app, "kiro-ai-key-openai") {
        let (ct, body) = build_wav_multipart(&wav, "whisper-1", lang);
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
    let status = cmd.status().map_err(|e| format!("launch_spawn: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("launch_exit_{}", status.code().unwrap_or(-1)))
    }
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
        r#"- {"type":"open_settings"} | {"type":"open_notepad"} | {"type":"open_calendar"} | {"type":"open_lyrics"} | {"type":"show_desktop"} | {"type":"toggle_dock"}"#,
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
            "open_app" => {
                if let Some(q) = obj.get("query").and_then(|v| v.as_str()).map(str::trim) {
                    if !q.is_empty() {
                        let clipped: String = q.chars().take(80).collect();
                        out.push(serde_json::json!({ "type": kind, "query": clipped }));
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
            | "show_desktop" | "toggle_dock" => {
                out.push(serde_json::json!({ "type": kind }));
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

async fn try_local_key_chat(
    app: &AppHandle,
    message: &str,
    lang: &str,
    context: &serde_json::Value,
) -> Option<(String, String, Vec<serde_json::Value>)> {
    let client = http_client().ok()?;
    let sys = build_local_jarvis_system_prompt(lang, context);

    if let Some(key) = read_local_setting(app, "kiro-ai-key-groq") {
        let payload = serde_json::json!({
            "model": "llama-3.3-70b-versatile",
            "messages": [
                { "role": "system", "content": sys },
                { "role": "user", "content": message }
            ],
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
        let payload = serde_json::json!({
            "systemInstruction": { "parts": [{ "text": sys }] },
            "contents": [{ "role": "user", "parts": [{ "text": message }] }],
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
            "messages": [
                { "role": "system", "content": sys },
                { "role": "user", "content": message }
            ],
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
            "messages": [
                { "role": "system", "content": sys },
                { "role": "user", "content": message }
            ],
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

    None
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
    request_session(&app, lang.as_deref()).await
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

    let token = ensure_session_token(&app, lang.as_deref()).await?;
    let lang_q = lang.as_deref().unwrap_or("tr").to_string();

    // 1. Primary on Windows: local open-source whisper.cpp (0 API key, 0 Cloudflare 4006, <1s)
    #[cfg(kiro_windows)]
    if let Some((exe, model)) = stt_paths(&app) {
        let wav_bg = wav.clone();
        let lang_bg = lang_q.clone();
        if let Ok(Ok(text)) = tokio::task::spawn_blocking(move || {
            transcribe_with_whisper_cpp(&exe, &model, &wav_bg, &lang_bg)
        })
        .await
        {
            return Ok(JarvisTranscribeReply {
                text,
                language: lang_q,
                quota: None,
            });
        }
    }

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
            return Ok(JarvisTranscribeReply {
                text,
                language: lang_q,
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

    Ok(JarvisTranscribeReply {
        text: data.text,
        language: data.language,
        quota: data.quota,
    })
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
    let client = http_client()?;
    let payload = serde_json::json!({
        "message": trimmed,
        "lang": lang.as_deref().unwrap_or("tr"),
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
            try_local_key_chat(&app, trimmed, lang.as_deref().unwrap_or("tr"), &context).await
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
    _app: AppHandle,
    text: String,
    lang: Option<String>,
) -> Result<JarvisTtsAudio, String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Ok(JarvisTtsAudio {
            mime: String::new(),
            data_b64: String::new(),
        });
    }
    let lang_str = lang.unwrap_or_else(|| "tr".to_string());

    // 1. Primary: studio-quality open-source Edge Neural TTS (tr-TR-AhmetNeural / en-GB-RyanNeural).
    if let Ok(mp3) = synthesize_edge_neural_mp3(&trimmed, &lang_str).await {
        return Ok(JarvisTtsAudio {
            mime: "audio/mpeg".to_string(),
            data_b64: BASE64_STD.encode(mp3),
        });
    }

    // 2. Offline fallback: Windows OneCore TTS.
    let text_bg = trimmed;
    let lang_bg = lang_str;
    match tokio::task::spawn_blocking(move || synthesize_windows_tts_wav(&text_bg, &lang_bg)).await {
        Ok(Ok(wav)) if !wav.is_empty() => Ok(JarvisTtsAudio {
            mime: "audio/wav".to_string(),
            data_b64: BASE64_STD.encode(wav),
        }),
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
    fn edge_neural_tts_produces_valid_mp3() {
        let mp3 = tauri::async_runtime::block_on(synthesize_edge_neural_mp3(
            "Merhaba efendim, tüm sistemler çevrimiçi.",
            "tr",
        ))
        .expect("Edge Neural TTS AhmetNeural should succeed");
        assert!(mp3.len() > 1000, "MP3 unexpectedly short: {}", mp3.len());
    }

    #[cfg(kiro_windows)]
    #[test]
    fn windows_tts_produces_valid_wav() {
        let wav = synthesize_windows_tts_wav("Merhaba efendim.", "tr").expect("WinRT TTS should succeed");
        assert!(wav.len() > 1000, "WAV unexpectedly short: {}", wav.len());
        assert_eq!(&wav[0..4], b"RIFF");
    }
}
