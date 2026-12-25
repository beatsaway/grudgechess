/**
 * Plays Alba's local Piper WAVs through Web Audio and exposes a small amplitude
 * meter so Rook's beak and the voice waveform can follow the actual speech.
 */
export class PiperVoicePlayer {
  constructor() {
    this.ctx = null;
    this.source = null;
    this.analyser = null;
    this.meter = null;
    this.token = 0;
    this.playing = false;
    this._finish = null;
    this._started = false;
  }

  async unlock() {
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return false;
      }
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* browser may wait for a gesture */ }
    }
    return this.ctx.state === 'running';
  }

  async ensureContext() {
    const ok = await this.unlock();
    return ok ? this.ctx : null;
  }

  stop() {
    this.token += 1;
    const source = this.source;
    this.source = null;
    if (source) {
      try { source.onended = null; } catch { /* detached */ }
      try { source.stop(); } catch { /* ended */ }
      try { source.disconnect(); } catch { /* detached */ }
    }
    this._stopMeter();
    const finish = this._finish;
    this._finish = null;
    this.playing = false;
    this._started = false;
    if (finish) finish();
  }

  _stopMeter() {
    if (this.meter) cancelAnimationFrame(this.meter);
    this.meter = null;
  }

  /**
   * Synthesise and play one line. Resolves with 'ended', 'cancelled' or
   * 'failed'. Callbacks fire only for the current token.
   */
  async play(piper, text, { onStart, onLevel } = {}) {
    const token = ++this.token;
    let wav;
    try {
      wav = await piper.synthesize(text);
    } catch (error) {
      console.warn('[GRUDGE] Piper synthesis failed:', error);
      return token === this.token ? 'failed' : 'cancelled';
    }
    if (token !== this.token) return 'cancelled';
    const ctx = await this.ensureContext();
    if (!ctx) return token === this.token ? 'failed' : 'cancelled';
    let audio;
    try {
      audio = await ctx.decodeAudioData(wav);
    } catch (error) {
      console.warn('[GRUDGE] Piper audio decode failed:', error);
      return token === this.token ? 'failed' : 'cancelled';
    }
    if (token !== this.token) return 'cancelled';
    return new Promise((resolve) => {
      if (token !== this.token) { resolve('cancelled'); return; }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const source = ctx.createBufferSource();
      source.buffer = audio;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      const data = new Uint8Array(analyser.fftSize);
      this.source = source;
      this.analyser = analyser;
      this._started = false;
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        this._stopMeter();
        if (this.source === source) this.source = null;
        if (this._finish === finish) this._finish = null;
        this.playing = false;
        this._started = false;
        try { analyser.disconnect(); } catch { /* detached */ }
        resolve(token === this.token ? result : 'cancelled');
      };
      this._finish = () => finish('cancelled');
      source.onended = () => finish('ended');
      const tick = () => {
        if (settled || this.source !== source) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const value = (data[i] - 128) / 128;
          sum += value * value;
        }
        const level = Math.min(1, Math.sqrt(sum / data.length) * 5.4);
        onLevel?.(level);
        this.meter = requestAnimationFrame(tick);
      };
      try {
        source.start(0);
        this.playing = true;
        this._started = true;
        onStart?.();
        tick();
      } catch {
        finish('failed');
      }
    });
  }
}
