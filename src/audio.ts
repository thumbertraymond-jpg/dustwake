/**
 * All sound in DUSTWAKE is synthesized with the Web Audio API.
 * No external sound files are loaded.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientStarted = false;
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('dustwake-muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  /** Call from a user gesture (button click or key press). */
  unlock(): void {
    this.ensure();
  }

  private ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    }
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(ctx.destination);
      this.noiseBuffer = this.makeNoise(ctx, 2.5);
      this.startAmbient();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      return ctx;
    } catch {
      this.ctx = null;
      this.master = null;
      return null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem('dustwake-muted', muted ? '1' : '0');
    } catch {
      // Storage can be unavailable in private windows. Mute still works for this session.
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.03);
    }
  }

  toggleMuted(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // A tiny bit of smoothing makes the wind feel less like static.
      last = last * 0.22 + white * 0.78;
      data[i] = last;
    }
    return buffer;
  }

  private startAmbient(): void {
    if (this.ambientStarted || !this.ctx || !this.master || !this.noiseBuffer) return;
    this.ambientStarted = true;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Low desert wind.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 240;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.07;
    wind.connect(windFilter).connect(windGain).connect(this.master);
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.07;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 95;
    windLfo.connect(windLfoGain).connect(windFilter.frequency);
    windLfo.start(now);
    wind.start(now);

    // Dry sand hiss.
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    hiss.loop = true;
    hiss.playbackRate.value = 1.35;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 1150;
    hissFilter.Q.value = 0.55;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.014;
    hiss.connect(hissFilter).connect(hissGain).connect(this.master);
    const hissLfo = ctx.createOscillator();
    hissLfo.frequency.value = 0.11;
    const hissLfoGain = ctx.createGain();
    hissLfoGain.gain.value = 380;
    hissLfo.connect(hissLfoGain).connect(hissFilter.frequency);
    hissLfo.start(now);
    hiss.start(now);
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  private noise(
    dur: number,
    gain: number,
    filterType: BiquadFilterType,
    f0: number,
    f1: number,
    delay = 0,
    q = 0.8,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(20, f0), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(env).connect(this.master);
    const offset = Math.random() * 1.8;
    src.start(t, offset);
    src.stop(t + dur + 0.05);
  }

  private safe(fn: () => void): void {
    try {
      if (!this.muted) {
        this.ensure();
        fn();
      }
    } catch {
      // Audio must never break gameplay.
    }
  }

  shoot(): void {
    this.safe(() => {
      this.noise(0.34, 0.55, 'lowpass', 4200, 500, 0, 0.6);
      this.noise(0.16, 0.3, 'highpass', 1600, 900, 0, 0.7);
      this.tone('sine', 165, 42, 0.28, 0.6);
      this.noise(0.5, 0.11, 'bandpass', 850, 420, 0.1, 0.7);
    });
  }

  empty(): void {
    this.safe(() => {
      this.tone('square', 1500, 700, 0.035, 0.045);
      this.noise(0.028, 0.05, 'highpass', 2200, 2000);
    });
  }

  swing(): void {
    this.safe(() => {
      this.noise(0.16, 0.15, 'bandpass', 1400, 320, 0, 1.3);
    });
  }

  hit(): void {
    this.safe(() => {
      this.tone('sine', 115, 50, 0.1, 0.3);
      this.noise(0.08, 0.16, 'lowpass', 1500, 300);
    });
  }

  kill(): void {
    this.safe(() => {
      this.tone('sine', 92, 36, 0.24, 0.34);
      this.noise(0.2, 0.16, 'lowpass', 950, 160);
      this.tone('triangle', 220, 110, 0.12, 0.08, 0.03);
    });
  }

  hurt(): void {
    this.safe(() => {
      this.tone('sawtooth', 190, 72, 0.2, 0.13);
      this.noise(0.12, 0.16, 'lowpass', 1200, 300);
    });
  }

  pickup(): void {
    this.safe(() => {
      this.tone('triangle', 660, 660, 0.07, 0.1);
      this.tone('triangle', 990, 990, 0.09, 0.1, 0.065);
    });
  }

  drink(): void {
    this.safe(() => {
      this.tone('sine', 360, 250, 0.09, 0.13);
      this.tone('sine', 310, 210, 0.1, 0.11, 0.12);
    });
  }

  eat(): void {
    this.safe(() => {
      this.noise(0.1, 0.12, 'lowpass', 800, 300);
      this.noise(0.08, 0.1, 'lowpass', 650, 280, 0.14);
    });
  }

  heal(): void {
    this.safe(() => {
      this.tone('triangle', 440, 880, 0.24, 0.09);
      this.tone('sine', 660, 990, 0.28, 0.06, 0.08);
      this.noise(0.18, 0.045, 'highpass', 2000, 3200, 0.02);
    });
  }

  alert(): void {
    this.safe(() => {
      this.tone('sawtooth', 320, 300, 0.2, 0.055);
      this.tone('sawtooth', 452, 430, 0.24, 0.045, 0.05);
    });
  }

  netThrow(): void {
    this.safe(() => {
      this.noise(0.28, 0.18, 'bandpass', 950, 280, 0, 1.2);
      this.tone('sine', 250, 150, 0.2, 0.07);
    });
  }

  netHit(): void {
    this.safe(() => {
      this.tone('sine', 130, 58, 0.18, 0.24);
      this.noise(0.16, 0.14, 'lowpass', 900, 200);
    });
  }

  part(): void {
    this.safe(() => {
      const notes = [392, 523.25, 659.25, 783.99];
      notes.forEach((n, i) => this.tone('triangle', n, n, 0.2, 0.11, i * 0.085));
      this.tone('sine', 783.99, 783.99, 0.5, 0.06, 0.3);
    });
  }

  deny(): void {
    this.safe(() => {
      this.tone('square', 170, 130, 0.09, 0.035);
      this.tone('square', 130, 100, 0.11, 0.035, 0.1);
    });
  }

  win(): void {
    this.safe(() => {
      const notes = [392, 493.88, 587.33, 783.99, 1046.5];
      notes.forEach((n, i) => this.tone('triangle', n, n, 0.55, 0.1, i * 0.15));
      this.tone('sine', 261.63, 261.63, 1.4, 0.06, 0.1);
    });
  }

  death(): void {
    this.safe(() => {
      this.tone('sawtooth', 185, 45, 1.05, 0.12);
      this.tone('sine', 80, 35, 1.2, 0.16, 0.08);
      this.noise(0.9, 0.1, 'lowpass', 700, 90, 0.05);
    });
  }

  click(): void {
    this.safe(() => {
      this.tone('triangle', 520, 520, 0.045, 0.05);
    });
  }
}
