class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'triangle', gainVal = 0.12, delay = 0): void {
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
    this.tone(540, 0.06, 'sine', 0.08);
  }

  move(): void {
    this.tone(240, 0.08, 'triangle', 0.09);
    this.tone(330, 0.07, 'triangle', 0.07, 0.05);
  }

  attack(): void {
    this.tone(170, 0.14, 'sawtooth', 0.14);
    this.tone(110, 0.18, 'square', 0.1, 0.04);
  }

  kill(): void {
    this.tone(220, 0.1, 'sawtooth', 0.12);
    this.tone(140, 0.18, 'sawtooth', 0.12, 0.06);
    this.tone(90, 0.25, 'triangle', 0.12, 0.12);
  }

  coin(): void {
    this.tone(880, 0.09, 'sine', 0.1);
    this.tone(1320, 0.14, 'sine', 0.1, 0.06);
  }

  build(): void {
    this.tone(320, 0.09, 'triangle', 0.11);
    this.tone(480, 0.12, 'triangle', 0.11, 0.07);
    this.tone(640, 0.14, 'sine', 0.09, 0.13);
  }

  levelUp(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 0.22, 'triangle', 0.12, i * 0.08);
    });
  }

  guardian(): void {
    // Epic horn chord!
    [130.81, 196.0, 261.63, 329.63, 392.0].forEach((f, i) => {
      this.tone(f, 0.65, 'sawtooth', 0.08, i * 0.06);
    });
    this.tone(523.25, 0.7, 'triangle', 0.12, 0.35);
  }

  turn(): void {
    this.tone(440, 0.12, 'sine', 0.08);
    this.tone(587.33, 0.18, 'sine', 0.09, 0.08);
  }

  victory(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone(f, 0.32, 'triangle', 0.12, i * 0.1);
    });
  }
}

export const sound = new SoundEngine();
