/**
 * Tiny Web Audio synthesizer for GRUDGE's tactile game sounds. No audio files
 * and no network requests: every knock, capture, check and little victory is
 * generated in the browser.
 */
export class SoundKit {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
  }

  async unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.46;
        this.master.connect(this.ctx.destination);
        const length = Math.floor(this.ctx.sampleRate * 0.35);
        this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        let last = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          last = last * 0.55 + white * 0.45;
          data[i] = last * (1 - i / length) ** 1.3;
        }
      } catch {
        return false;
      }
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* audio remains optional */ }
    }
    return this.ctx.state === 'running';
  }

  ready() {
    if (!this.enabled || !this.ctx) return false;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx.state !== 'closed';
  }

  tone({ freq, endFreq = freq, type = 'sine', duration = 0.12, gain = 0.08, delay = 0 }) {
    if (!this.ready()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + Math.min(0.014, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  noise({ duration = 0.09, gain = 0.07, frequency = 800, q = 0.8, type = 'bandpass', delay = 0 }) {
    if (!this.ready() || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, now);
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.009);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(env).connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.03);
  }

  ui() {
    this.tone({ freq: 540, endFreq: 650, type: 'sine', duration: 0.055, gain: 0.032 });
  }

  select() {
    this.tone({ freq: 440, endFreq: 590, type: 'sine', duration: 0.055, gain: 0.04 });
  }

  deny() {
    this.tone({ freq: 153, endFreq: 118, type: 'triangle', duration: 0.11, gain: 0.075 });
  }

  move(color = 'w') {
    const base = color === 'w' ? 164 : 132;
    this.noise({ duration: 0.055, gain: 0.075, frequency: 1300, q: 0.65 });
    this.tone({ freq: base, endFreq: base * 0.48, type: 'sine', duration: 0.115, gain: 0.16 });
  }

  capture() {
    this.noise({ duration: 0.08, gain: 0.115, frequency: 1050, q: 0.7 });
    this.tone({ freq: 156, endFreq: 67, type: 'triangle', duration: 0.16, gain: 0.19 });
    this.noise({ duration: 0.07, gain: 0.075, frequency: 750, q: 0.7, delay: 0.075 });
    this.tone({ freq: 118, endFreq: 55, type: 'sine', duration: 0.16, gain: 0.15, delay: 0.075 });
  }

  check() {
    this.tone({ freq: 740, endFreq: 740, type: 'triangle', duration: 0.15, gain: 0.085 });
    this.tone({ freq: 988, endFreq: 988, type: 'triangle', duration: 0.22, gain: 0.09, delay: 0.095 });
    this.noise({ duration: 0.1, gain: 0.035, frequency: 2300, q: 1.3, delay: 0.02 });
  }

  takeback() {
    this.tone({ freq: 480, endFreq: 300, type: 'sine', duration: 0.11, gain: 0.055 });
    this.tone({ freq: 360, endFreq: 230, type: 'sine', duration: 0.11, gain: 0.045, delay: 0.06 });
  }

  gameOver(outcome) {
    if (outcome === 'win') {
      [392, 523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        this.tone({ freq, type: 'triangle', duration: i === 4 ? 0.5 : 0.22, gain: 0.085, delay: i * 0.105 });
        this.tone({ freq: freq / 2, type: 'sine', duration: 0.25, gain: 0.045, delay: i * 0.105 });
      });
    } else if (outcome === 'loss') {
      [329.63, 293.66, 246.94, 174.61].forEach((freq, i) => {
        this.tone({ freq, type: 'triangle', duration: i === 3 ? 0.65 : 0.3, gain: 0.085, delay: i * 0.17 });
        this.tone({ freq: freq / 2, type: 'sine', duration: 0.36, gain: 0.07, delay: i * 0.17 });
      });
    } else {
      [392, 440, 392].forEach((freq, i) => {
        this.tone({ freq, type: 'sine', duration: 0.3, gain: 0.07, delay: i * 0.16 });
      });
    }
  }
}
