/** Kodla üretilen oyun sesleri: motor, telsiz, patlama, uyarı. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private engine!: { a: OscillatorNode; b: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  private noise!: AudioBuffer;
  private lastWarn = 0;
  muted = false;

  /** Dokunma ya da tıklama içinden çağrılmalı. */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx;
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.5;
    const lim = c.createDynamicsCompressor();
    this.out.connect(lim).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const a = c.createOscillator(), b = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    a.type = 'sawtooth';
    b.type = 'triangle';
    f.type = 'lowpass';
    f.frequency.value = 320;
    g.gain.value = 0;
    a.connect(f); b.connect(f); f.connect(g).connect(this.out);
    a.start(); b.start();
    this.engine = { a, b, f, g };
  }

  mute(on: boolean): void {
    this.muted = on;
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  flight(speed: number, active: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = speed / 58;
    this.engine.a.frequency.setTargetAtTime(52 * k, t, 0.2);
    this.engine.b.frequency.setTargetAtTime(105 * k, t, 0.2);
    this.engine.f.frequency.setTargetAtTime(220 + 190 * k, t, 0.2);
    this.engine.g.gain.setTargetAtTime(active ? 0.13 : 0, t, 0.25);
  }

  private tone(f0: number, f1: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, freq: number, gain: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(60, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + dur);
  }

  click(): void { this.tone(620, 760, 0.07, 0.15, 'triangle'); }
  deny(): void { this.tone(220, 160, 0.18, 0.2, 'square'); }
  order(): void { this.tone(740, 740, 0.08, 0.2, 'triangle'); this.tone(990, 990, 0.12, 0.2, 'triangle', 0.09); }
  radio(): void { this.burst(0.09, 5000, 0.05); this.tone(1250, 1200, 0.05, 0.05, 'square', 0.02); }
  found(): void { [660, 880, 1320].forEach((f, i) => this.tone(f, f, 0.16, 0.2, 'triangle', i * 0.08)); }
  drop(): void { this.tone(900, 240, 0.7, 0.14); }
  zap(): void { this.tone(2200, 120, 0.3, 0.16, 'sawtooth'); }
  boom(): void { this.burst(1.6, 1400, 1); this.tone(110, 28, 1, 0.8); }
  win(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.4, 0.22, 'triangle', i * 0.13)); }
  lose(): void { [392, 330, 262].forEach((f, i) => this.tone(f, f * 0.97, 0.5, 0.22, 'triangle', i * 0.2)); }
  warn(): void {
    if (!this.ctx || this.ctx.currentTime - this.lastWarn < 0.7) return;
    this.lastWarn = this.ctx.currentTime;
    this.tone(980, 980, 0.12, 0.16, 'square');
    this.tone(740, 740, 0.12, 0.16, 'square', 0.16);
  }
}
