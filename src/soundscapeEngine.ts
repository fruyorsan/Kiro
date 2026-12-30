/**
 * Kiro Atmosfer — zero-asset procedural Web Audio spatial focus soundscape engine.
 *
 * All four channels (rain, brown noise, fireplace, ocean) are synthesized purely
 * via looped AudioBuffers + BiquadFilterNode/LFO modulation. When every channel
 * is stopped, the AudioContext is closed and nulled so idle CPU/RAM is zero.
 */

export type SoundscapeChannel = "rain" | "brown" | "fire" | "ocean";

export interface SoundscapeState {
  volumes: Record<SoundscapeChannel, number>;
  active: boolean;
  previewUntil: number | null;
}

export interface SoundscapePreset {
  id: string;
  labelTr: string;
  labelEn: string;
  volumes: Record<SoundscapeChannel, number>;
}

export const SOUNDSCAPE_CHANNELS: SoundscapeChannel[] = ["rain", "brown", "fire", "ocean"];

export const SOUNDSCAPE_PRESETS: SoundscapePreset[] = [
  {
    id: "deep-focus",
    labelTr: "Derin Odak",
    labelEn: "Deep Focus",
    volumes: { rain: 0.35, brown: 0.55, fire: 0, ocean: 0 },
  },
  {
    id: "cozy-night",
    labelTr: "Şömine & Yağmur",
    labelEn: "Rainy Cabin",
    volumes: { rain: 0.5, brown: 0, fire: 0.52, ocean: 0 },
  },
  {
    id: "coast",
    labelTr: "Gece Sahili",
    labelEn: "Night Coast",
    volumes: { rain: 0.15, brown: 0.2, fire: 0, ocean: 0.65 },
  },
];

const STORAGE_KEY = "kiro-atmosfer-levels";
export const ATMOSFER_AUTO_POMO_KEY = "kiro-atmosfer-auto-pomo";

function loadSavedVolumes(): Record<SoundscapeChannel, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (raw && typeof raw === "object") {
      return {
        rain: clamp01(Number(raw.rain ?? 0)),
        brown: clamp01(Number(raw.brown ?? 0)),
        fire: clamp01(Number(raw.fire ?? 0)),
        ocean: clamp01(Number(raw.ocean ?? 0)),
      };
    }
  } catch {
    /* ignore */
  }
  return { rain: 0.45, brown: 0.35, fire: 0, ocean: 0 };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function saveVolumes(v: Record<SoundscapeChannel, number>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

interface ChannelGraph {
  gain: GainNode;
  cleanup: () => void;
}

class SoundscapeEngine {
  private ctx: AudioContext | null = null;
  private graphs: Partial<Record<SoundscapeChannel, ChannelGraph>> = {};
  private volumes: Record<SoundscapeChannel, number> = loadSavedVolumes();
  private active = false;
  private previewUntil: number | null = null;
  private previewTimer: number | null = null;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  getState(): SoundscapeState {
    return {
      volumes: { ...this.volumes },
      active: this.active,
      previewUntil: this.previewUntil,
    };
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, kind: "white" | "pink" | "brown"): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (kind === "white") {
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      } else if (kind === "pink") {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.055;
          b6 = w * 0.115926;
        }
      } else {
        let last = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          data[i] = last * 3.0;
        }
      }
    }
    return buffer;
  }

  private buildChannel(ctx: AudioContext, channel: SoundscapeChannel): ChannelGraph {
    const out = ctx.createGain();
    out.gain.value = this.volumes[channel] * 0.55;
    out.connect(ctx.destination);

    const stoppers: Array<() => void> = [];

    if (channel === "rain") {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 4, "pink");
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1150;
      bp.Q.value = 0.45;
      const hi = ctx.createBiquadFilter();
      hi.type = "highpass";
      hi.frequency.value = 280;
      src.connect(hi);
      hi.connect(bp);
      bp.connect(out);
      src.start();
      stoppers.push(() => { try { src.stop(); src.disconnect(); } catch {} });
    } else if (channel === "brown") {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 5, "brown");
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 260;
      src.connect(lp);
      lp.connect(out);
      src.start();
      stoppers.push(() => { try { src.stop(); src.disconnect(); } catch {} });
    } else if (channel === "fire") {
      // Warm low rumble + crisp crackle impulses
      const bed = ctx.createBufferSource();
      bed.buffer = this.createNoiseBuffer(ctx, 4, "brown");
      bed.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 180;
      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.65;
      bed.connect(lp);
      lp.connect(bedGain);
      bedGain.connect(out);
      bed.start();

      const crackleBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      const d = crackleBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        d[i] = Math.random() > 0.9986 ? (Math.random() * 2 - 1) * 0.95 : 0;
      }
      const crackle = ctx.createBufferSource();
      crackle.buffer = crackleBuf;
      crackle.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1400;
      const cGain = ctx.createGain();
      cGain.gain.value = 0.45;
      crackle.connect(hp);
      hp.connect(cGain);
      cGain.connect(out);
      crackle.start();

      stoppers.push(() => {
        try { bed.stop(); bed.disconnect(); } catch {}
        try { crackle.stop(); crackle.disconnect(); } catch {}
      });
    } else {
      // Ocean: pink noise modulated by slow wave LFO
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 6, "pink");
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 460;
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.55;
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.13;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.35;
      lfo.connect(lfoDepth);
      lfoDepth.connect(waveGain.gain);
      const lfoFreqDepth = ctx.createGain();
      lfoFreqDepth.gain.value = 260;
      lfo.connect(lfoFreqDepth);
      lfoFreqDepth.connect(lp.frequency);
      src.connect(lp);
      lp.connect(waveGain);
      waveGain.connect(out);
      src.start();
      lfo.start();
      stoppers.push(() => {
        try { src.stop(); src.disconnect(); } catch {}
        try { lfo.stop(); lfo.disconnect(); } catch {}
      });
    }

    return {
      gain: out,
      cleanup: () => {
        for (const s of stoppers) s();
        try { out.disconnect(); } catch {}
      },
    };
  }

  private ensureContext(): AudioContext | null {
    try {
      if (!this.ctx || this.ctx.state === "closed") {
        this.ctx = new AudioContext();
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private syncGraph() {
    if (!this.active) {
      this.teardown();
      return;
    }
    const anyOn = SOUNDSCAPE_CHANNELS.some((c) => this.volumes[c] > 0.01);
    if (!anyOn) {
      this.active = false;
      this.teardown();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;

    for (const ch of SOUNDSCAPE_CHANNELS) {
      const vol = this.volumes[ch];
      const existing = this.graphs[ch];
      if (vol <= 0.01) {
        if (existing) {
          existing.cleanup();
          delete this.graphs[ch];
        }
        continue;
      }
      if (existing) {
        existing.gain.gain.setTargetAtTime(vol * 0.55, ctx.currentTime, 0.08);
      } else {
        this.graphs[ch] = this.buildChannel(ctx, ch);
      }
    }
  }

  private teardown() {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.previewUntil = null;
    for (const ch of SOUNDSCAPE_CHANNELS) {
      this.graphs[ch]?.cleanup();
      delete this.graphs[ch];
    }
    if (this.ctx) {
      const old = this.ctx;
      this.ctx = null;
      try {
        void old.close().catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }

  start() {
    if (!SOUNDSCAPE_CHANNELS.some((c) => this.volumes[c] > 0.01)) {
      this.volumes.rain = 0.45;
      saveVolumes(this.volumes);
    }
    this.active = true;
    this.syncGraph();
    this.emit();
  }

  stopAll() {
    this.active = false;
    this.teardown();
    this.emit();
  }

  togglePlayback() {
    if (this.active) this.stopAll();
    else this.start();
  }

  setChannel(channel: SoundscapeChannel, volume: number) {
    this.volumes[channel] = clamp01(volume);
    saveVolumes(this.volumes);
    if (this.volumes[channel] > 0.01 && !this.active) {
      this.active = true;
    }
    this.syncGraph();
    this.emit();
  }

  toggleChannel(channel: SoundscapeChannel, enabled: boolean) {
    if (enabled) {
      if (this.volumes[channel] < 0.15) this.volumes[channel] = 0.48;
      this.active = true;
    } else {
      this.volumes[channel] = 0;
    }
    saveVolumes(this.volumes);
    this.syncGraph();
    this.emit();
  }

  applyPreset(presetId: string) {
    const preset = SOUNDSCAPE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.volumes = { ...preset.volumes };
    saveVolumes(this.volumes);
    this.active = true;
    this.syncGraph();
    this.emit();
  }

  startPreview(durationMs = 15_000) {
    if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
    this.previewUntil = Date.now() + durationMs;
    this.start();
    this.previewTimer = window.setTimeout(() => {
      this.stopAll();
    }, durationMs);
    this.emit();
  }
}

export const soundscapeEngine = new SoundscapeEngine();
