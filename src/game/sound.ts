import { TribeId } from './types';

const AUDIO_PREFS_KEY = 'hexonia_reborn_audio_prefs_v1';

interface TribeMusicTheme {
  scale: number[]; // Hz
  bass: number[];
  tempoMs: number;
  melodyWave: OscillatorType;
  pluckWave: OscillatorType;
}

const TRIBE_THEMES: Record<TribeId, TribeMusicTheme> = {
  // Frelia: Warm Celtic major harp & soft flute
  frelia: {
    scale: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25],
    bass: [130.81, 146.83, 164.81, 196.0],
    tempoMs: 460,
    melodyWave: 'sine',
    pluckWave: 'triangle',
  },
  // Arthunion: Noble maritime Lydian/Major strings & bright chimes
  arthunion: {
    scale: [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99],
    bass: [146.83, 164.81, 196.0, 220.0],
    tempoMs: 440,
    melodyWave: 'triangle',
    pluckWave: 'sine',
  },
  // Arabis: Exotic Desert Hijaz scale (D, Eb, F#, G, A, Bb, C, D)
  arabis: {
    scale: [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 523.25, 587.33],
    bass: [146.83, 155.56, 196.0, 220.0],
    tempoMs: 420,
    melodyWave: 'triangle',
    pluckWave: 'sawtooth',
  },
  // Hann: Serene East-Asian Pentatonic Guzheng & Bamboo Flute
  hann: {
    scale: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 783.99],
    bass: [130.81, 164.81, 196.0, 220.0],
    tempoMs: 500,
    melodyWave: 'sine',
    pluckWave: 'triangle',
  },
  // Katumba: Rhythmic Andean/Jungle Pentatonic Marimba & Pan-Flute
  katumba: {
    scale: [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
    bass: [110.0, 130.81, 146.83, 164.81],
    tempoMs: 390,
    melodyWave: 'sine',
    pluckWave: 'triangle',
  },
  // Ragnar: Heroic Nordic Dorian Strings & Deep Fjord War-Horn
  ragnar: {
    scale: [246.94, 277.18, 293.66, 329.63, 369.99, 415.3, 440.0, 493.88],
    bass: [123.47, 146.83, 164.81, 185.0],
    tempoMs: 470,
    melodyWave: 'sawtooth',
    pluckWave: 'triangle',
  },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;
  musicMuted = false;

  private currentTribe: TribeId = 'frelia';
  private musicTimer: number | null = null;
  private step = 0;
  private oceanNode: AudioBufferSourceNode | null = null;
  private oceanMasterGain: GainNode | null = null;

  constructor() {
    this.loadPrefs();
  }

  private loadPrefs(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(AUDIO_PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw) as { muted?: boolean; musicMuted?: boolean };
      this.muted = Boolean(prefs.muted);
      this.musicMuted = Boolean(prefs.musicMuted);
    } catch {
      // ignore invalid storage
    }
  }

  private savePrefs(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify({ muted: this.muted, musicMuted: this.musicMuted }));
    } catch {
      // ignore quota errors
    }
  }

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Start or switch tribe-themed ambient fantasy soundtrack + gentle ocean breeze */
  setMusicTheme(tribeId: TribeId): void {
    this.currentTribe = tribeId;
    if (!this.musicMuted) {
      this.startMusicLoop();
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.savePrefs();
    return this.muted;
  }

  toggleMusic(): boolean {
    this.musicMuted = !this.musicMuted;
    this.savePrefs();
    if (this.musicMuted) {
      this.stopMusicLoop();
    } else {
      this.startMusicLoop();
    }
    return this.musicMuted;
  }

  private startOceanAmbience(ctx: AudioContext): void {
    if (this.oceanNode) return;
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (last + 0.02 * white) / 1.02;
      last = data[i];
      data[i] *= 2.4;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    // LFO modulates waveGain, while a separate masterGain cleanly silences to 0 when muted!
    const waveGain = ctx.createGain();
    waveGain.gain.value = 0.022;

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.14;
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain);
    lfoGain.connect(waveGain.gain);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.musicMuted ? 0 : 1;

    noise.connect(filter);
    filter.connect(waveGain);
    waveGain.connect(masterGain);
    masterGain.connect(ctx.destination);
    noise.start();
    lfo.start();

    this.oceanNode = noise;
    this.oceanMasterGain = masterGain;
  }

  private startMusicLoop(): void {
    if (this.musicMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;

    this.startOceanAmbience(ctx);
    if (this.oceanMasterGain) {
      this.oceanMasterGain.gain.setTargetAtTime(1, ctx.currentTime, 0.25);
    }

    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }

    const theme = TRIBE_THEMES[this.currentTribe];
    const pattern = [0, 2, 4, 5, 4, 2, 3, 1, 0, 4, 6, 5, 4, 3, 2, -1];

    this.musicTimer = window.setInterval(() => {
      if (this.musicMuted || !this.ctx || this.ctx.state !== 'running') return;
      const t = TRIBE_THEMES[this.currentTribe];
      const idx = this.step % pattern.length;
      const noteIdx = pattern[idx];

      if (this.step % 4 === 0) {
        const bFreq = t.bass[Math.floor(this.step / 4) % t.bass.length];
        this.playWarmNote(bFreq, 1.85, 'sine', 0.042, 480);
      }

      if (noteIdx >= 0) {
        const freq = t.scale[noteIdx % t.scale.length];
        this.playWarmNote(freq, 0.65, t.pluckWave, t.pluckWave === 'sawtooth' ? 0.022 : 0.036, 1400);
      }

      if (this.step % 8 === 2 || this.step % 8 === 6) {
        const mIdx = (Math.floor(this.step / 2) + (this.step % 3)) % t.scale.length;
        const mFreq = t.scale[mIdx];
        this.playWarmNote(mFreq, 1.15, t.melodyWave, 0.028, 1200, 0.08);
      }

      this.step++;
    }, theme.tempoMs);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.oceanMasterGain && this.ctx) {
      this.oceanMasterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.18);
    }
  }

  private playWarmNote(
    freq: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    cutoff = 1200,
    attack = 0.03
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'triangle', gainVal = 0.11, delay = 0): void {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click(): void {
    this.tone(560, 0.055, 'sine', 0.08);
  }

  undo(): void {
    this.tone(420, 0.07, 'sine', 0.08);
    this.tone(310, 0.09, 'sine', 0.07, 0.045);
  }

  move(): void {
    this.tone(260, 0.08, 'triangle', 0.09);
    this.tone(360, 0.07, 'triangle', 0.07, 0.05);
  }

  attack(): void {
    this.tone(185, 0.13, 'sawtooth', 0.12);
    this.tone(115, 0.17, 'square', 0.08, 0.04);
  }

  kill(): void {
    this.tone(230, 0.1, 'sawtooth', 0.11);
    this.tone(145, 0.18, 'sawtooth', 0.1, 0.06);
    this.tone(92, 0.24, 'triangle', 0.1, 0.12);
  }

  coin(): void {
    this.tone(880, 0.09, 'sine', 0.09);
    this.tone(1320, 0.14, 'sine', 0.09, 0.06);
  }

  build(): void {
    this.tone(330, 0.09, 'triangle', 0.1);
    this.tone(495, 0.12, 'triangle', 0.1, 0.07);
    this.tone(660, 0.14, 'sine', 0.08, 0.13);
  }

  levelUp(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 0.24, 'triangle', 0.11, i * 0.08);
    });
  }

  guardian(): void {
    [130.81, 196.0, 261.63, 329.63, 392.0].forEach((f, i) => {
      this.tone(f, 0.65, 'sawtooth', 0.07, i * 0.06);
    });
    this.tone(523.25, 0.72, 'triangle', 0.11, 0.35);
  }

  turn(): void {
    this.tone(440, 0.12, 'sine', 0.08);
    this.tone(587.33, 0.18, 'sine', 0.085, 0.08);
  }

  victory(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone(f, 0.32, 'triangle', 0.11, i * 0.1);
    });
  }
}

export const sound = new SoundEngine();
