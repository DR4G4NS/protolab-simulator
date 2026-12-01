// ============================================================================
// ProtoLab v3 — Procedural Web Audio Synthesizer (Mute by Default)
// Synthesizes Piezo Buzzer, Multimeter Continuity Beep, Capacitor Explosion Pop,
// Electric Arc Spark Zap, Thermal Burn Sizzle, Glass Fuse Blow Snap, and
// Mechanical Relay Armature Click with zero external audio files.
// Safely no-ops in workers and headless environments.
// ============================================================================

import { ThermalEvent } from '../types/circuit';

export class LabAudioSynth {
  private ctx: AudioContext | null = null;
  private effects: GainNode | null = null;
  private lastFrequency = 0;
  private noiseBuffer: AudioBuffer | null = null;
  private buzzerOsc: OscillatorNode | null = null;
  private buzzerGain: GainNode | null = null;
  private beepOsc: OscillatorNode | null = null;
  private beepGain: GainNode | null = null;
  private resumePending?: Promise<void>;
  private gainTargets = new WeakMap<GainNode, number>();
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.silenceAll();
    } else {
      this.ensureContext();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended' && !this.resumePending) {
      this.resumePending = this.ctx.resume().catch(() => {}).finally(() => { this.resumePending = undefined; });
    }
    return this.ctx;
  }

  private effectsOutput(ctx: AudioContext) {
    if (!this.effects) {
      this.effects = ctx.createGain();
      this.effects.connect(ctx.destination);
    }
    return this.effects;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Triggers procedural lab sound FX for discrete ThermalEvents.
   */
  public playThermalEvent(event: ThermalEvent): void {
    if (!this.enabled) return;
    switch (event.kind) {
      case 'explosion':
        this.playExplosion();
        break;
      case 'spark':
        this.playSpark();
        break;
      case 'burn':
        this.playBurn();
        break;
      case 'fuse_blow':
        this.playFuseBlow();
        break;
      case 'relay_click':
        this.playRelayClick();
        break;
    }
  }

  /**
   * Electrolytic capacitor explosion POP: sub-bass thump + filtered noise burst.
   */
  public playExplosion(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy low-frequency thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.22);
    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(oscGain);
    oscGain.connect(this.effectsOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.3);

    // Filtered noise pop + vent hiss
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.frequency.exponentialRampToValueAtTime(350, now + 0.45);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.28, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.effectsOutput(ctx));
    src.start(now);
    src.stop(now + 0.5);
  }

  /**
   * Short-circuit electric arc ZAP crackle.
   */
  public playSpark(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800 + Math.random() * 1200, now);
    filter.Q.value = 2.5;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.effectsOutput(ctx));
    src.start(now);
    src.stop(now + 0.06);
  }

  /**
   * Thermal burnout sizzle ("magic smoke").
   */
  public playBurn(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2200, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.effectsOutput(ctx));
    src.start(now);
    src.stop(now + 0.3);
  }

  /**
   * Glass fuse filament SNAP / TINK.
   */
  public playFuseBlow(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(3600, now);
    osc.frequency.exponentialRampToValueAtTime(900, now + 0.05);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.effectsOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.07);
    this.playSpark();
  }

  /**
   * Mechanical SPDT relay armature CLICK.
   */
  public playRelayClick(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.008;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? 1400 : 2400, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
      osc.connect(gain);
      gain.connect(this.effectsOutput(ctx));
      osc.start(t);
      osc.stop(t + 0.015);
    }
  }

  /**
   * Updates continuous piezo buzzer tone (freq in Hz; 0 = silent).
   */
  public updateBuzzer(freqHz: number): void {
    if (!this.enabled || freqHz < 40) {
      this.setGain(this.buzzerGain, 0);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.buzzerOsc || !this.buzzerGain) {
      this.buzzerOsc = ctx.createOscillator();
      this.buzzerGain = ctx.createGain();
      this.buzzerOsc.type = 'square';
      this.buzzerGain.gain.value = 0;
      this.buzzerOsc.connect(this.buzzerGain);
      this.buzzerGain.connect(ctx.destination);
      this.buzzerOsc.start();
    }

    const clampedFreq = Math.max(60, Math.min(12000, freqHz));
    if (this.lastFrequency !== clampedFreq) {
      this.buzzerOsc.frequency.setTargetAtTime(clampedFreq, ctx.currentTime, 0.015);
      this.lastFrequency = clampedFreq;
    }
    this.setGain(this.buzzerGain, 0.06);
  }

  /**
   * Updates continuous multimeter continuity beep (2700 Hz pure sine).
   */
  public updateContinuityBeep(active: boolean): void {
    if (!this.enabled || !active) {
      this.setGain(this.beepGain, 0);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.beepOsc || !this.beepGain) {
      this.beepOsc = ctx.createOscillator();
      this.beepGain = ctx.createGain();
      this.beepOsc.type = 'sine';
      this.beepOsc.frequency.value = 2700;
      this.beepGain.gain.value = 0;
      this.beepOsc.connect(this.beepGain);
      this.beepGain.connect(ctx.destination);
      this.beepOsc.start();
    }

    this.setGain(this.beepGain, 0.08);
  }

  public silenceAll(): void {
    this.effects?.disconnect();
    this.effects = null;
    this.setGain(this.buzzerGain, 0);
    this.setGain(this.beepGain, 0);
  }

  public dispose(): void {
    this.silenceAll();
    try {
      this.buzzerOsc?.stop();
      this.beepOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore teardown errors
    }
    this.buzzerOsc = null;
    this.buzzerGain = null;
    this.beepOsc = null;
    this.beepGain = null;
    this.ctx = null;
  }

  private setGain(gain: GainNode | null, value: number): void {
    if (!gain || !this.ctx || this.gainTargets.get(gain) === value) return;
    this.gainTargets.set(gain, value);
    try {
      if (value === 0) {
        gain.gain.cancelScheduledValues(this.ctx.currentTime);
        gain.gain.setValueAtTime(0, this.ctx.currentTime);
      } else gain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.015);
    } catch {
      // ignore
    }
  }
}
