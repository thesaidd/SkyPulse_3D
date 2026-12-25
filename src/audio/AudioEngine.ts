import type { SoundChannel } from '../state/store';

/** Tamamen sentezlenen kule sesleri: radar ping, TCAS uyarısı ve rüzgar. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<SoundChannel, GainNode>;
  private windFilter!: BiquadFilterNode;
  private windLevel!: GainNode;
  private lastAlert = 0;
  private enabled = false;
  private volume = 0.6;

  /** Kullanıcı hareketi içinden çağrılmalı (tarayıcı otomatik oynatma kuralı). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on && !this.ctx) this.build();
    if (!this.ctx) return;
    if (on) void this.ctx.resume();
    this.ramp(this.master.gain, on ? this.volume : 0, 0.15);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx && this.enabled) this.ramp(this.master.gain, v, 0.05);
  }

  setChannel(c: SoundChannel, on: boolean): void {
    if (this.ctx) this.ramp(this.buses[c].gain, on ? 1 : 0, 0.1);
  }

  setWind(knots: number): void {
    if (!this.ctx) return;
    const k = knots / 60;
    this.ramp(this.windLevel.gain, 0.015 + k * 0.2, 0.6);
    this.ramp(this.windFilter.frequency, 220 + k * 620, 0.6);
  }

  ping(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [delay, gain] of [[0, 0.16], [0.22, 0.05], [0.44, 0.018]] as const) {
      this.tone('sine', 1480, 1320, t + delay, 0.5, gain, this.buses.ping);
    }
  }

  /** Risk sürerken çağrılır; tekrar aralığı mesafeye göre daralır. */
  alert(urgency: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (t - this.lastAlert < 1.3 - urgency * 0.7) return;
    this.lastAlert = t;
    this.tone('triangle', 880, 880, t, 0.13, 0.22, this.buses.alert);
    this.tone('triangle', 1175, 1175, t + 0.16, 0.15, 0.22, this.buses.alert);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }

  private ready(): AudioContext | null {
    return this.enabled && this.ctx?.state === 'running' ? this.ctx : null;
  }

  private build(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter);
    const bus = () => {
      const g = ctx.createGain();
      g.connect(this.master);
      return g;
    };
    this.buses = { ping: bus(), alert: bus(), wind: bus() };

    const len = ctx.sampleRate * 6;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) {
      brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      // Döngü dikişini duyurmamak için uçları sıfıra çek.
      const edge = Math.min(1, i / 4000, (len - i) / 4000);
      data[i] = brown * 3.5 * edge;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.7;
    this.windLevel = ctx.createGain();
    this.windLevel.gain.value = 0.05;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 90;
    lfo.connect(lfoDepth).connect(this.windFilter.frequency);
    noise.connect(this.windFilter).connect(this.windLevel).connect(this.buses.wind);
    noise.start();
    lfo.start();
  }

  private tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, gain: number, out: AudioNode): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(f1, at + dur);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  private ramp(p: AudioParam, v: number, tau: number): void {
    p.setTargetAtTime(v, this.ctx!.currentTime, tau);
  }
}
