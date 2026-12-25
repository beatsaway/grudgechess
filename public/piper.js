/**
 * Local Piper Alba voice for GRUDGE.
 *
 * A single fixed voice (en_GB-alba-medium) run by ONNX Runtime WebAssembly in
 * this tab. No cloud TTS, no browser SpeechSynthesis, no voice picker.
 * Runtime assets are bundled under public/ from the workspace's Piper setup.
 */

const MODEL_ID = 'en_GB-alba-medium';
const MODEL_URL = `./voice/${MODEL_ID}.onnx`;
const CONFIG_URL = `./voice/${MODEL_ID}.onnx.json`;

export class PiperAlba {
  constructor({ onProgress } = {}) {
    this.onProgress = onProgress;
    this.phonemizer = null;
    this.phonemizerPromise = null;
    this.phonemeLines = [];
    this.voicePromise = null;
    this.voice = null;
  }

  assetUrl(relativePath) {
    return new URL(relativePath, import.meta.url).href;
  }

  async loadPhonemizer() {
    if (this.phonemizer) return this.phonemizer;
    if (!this.phonemizerPromise) {
      if (typeof globalThis.createPiperPhonemize !== 'function') {
        throw new Error('Piper phonemizer script did not load.');
      }
      this.phonemizerPromise = globalThis.createPiperPhonemize({
        locateFile: (path) => this.assetUrl(`./phonemize/${path}`),
        print: (data) => this.phonemeLines.push(String(data)),
        printErr: (line) => console.warn('[piper]', line),
      }).then((module) => {
        this.phonemizer = module;
        return module;
      }).catch((error) => {
        this.phonemizerPromise = null;
        throw error;
      });
    }
    return this.phonemizerPromise;
  }

  async loadVoice() {
    if (this.voice) return this.voice;
    if (this.voicePromise) return this.voicePromise;
    this.voicePromise = (async () => {
      const ort = globalThis.ort;
      if (!ort) throw new Error('ONNX Runtime did not load.');
      const configResponse = await fetch(CONFIG_URL, { cache: 'no-store' });
      if (!configResponse.ok) {
        throw new Error(`Alba config failed to load (${configResponse.status}).`);
      }
      const meta = await configResponse.json();
      const response = await fetch(MODEL_URL);
      if (!response.ok) throw new Error(`Alba voice failed to load (${response.status}).`);
      const total = Number(response.headers.get('Content-Length')) || 0;
      const reader = response.body.getReader();
      const parts = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.byteLength;
        this.onProgress?.({ loaded, total, fraction: total ? loaded / total : 0 });
      }
      const model = new Uint8Array(loaded);
      let offset = 0;
      for (const part of parts) {
        model.set(part, offset);
        offset += part.byteLength;
      }
      ort.env.wasm.wasmPaths = this.assetUrl('./vendor/piper/118/');
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.simd = true;
      const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      this.voice = {
        session,
        sampleRate: meta.audio.sample_rate,
        noiseScale: meta.inference.noise_scale,
        noiseW: meta.inference.noise_w,
        espeakVoice: meta.espeak.voice || 'en-gb-x-rp',
      };
      return this.voice;
    })();
    this.voicePromise.catch(() => { this.voicePromise = null; });
    return this.voicePromise;
  }

  phonemeIds(text, espeakVoice) {
    this.phonemeLines.length = 0;
    this.phonemizer.callMain([
      '-l', espeakVoice,
      '--input', JSON.stringify([{ text }]),
      '--espeak_data', '/espeak-ng-data',
    ]);
    const sentences = [];
    for (const raw of this.phonemeLines) {
      const line = raw.trim();
      if (!line.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.phoneme_ids?.length) sentences.push(parsed);
      } catch {
        // Emscripten occasionally writes non-JSON diagnostics on stdout.
      }
    }
    return sentences;
  }

  /** Synthesise a complete 16-bit mono WAV, sentence by sentence. */
  async synthesize(text) {
    const ort = globalThis.ort;
    if (!ort) throw new Error('ONNX Runtime did not load.');
    const voice = await this.loadVoice();
    if (!this.phonemizer) await this.loadPhonemizer();
    const clean = cleanForSpeech(text);
    const sentences = this.phonemeIds(clean, voice.espeakVoice);
    if (!sentences.length) throw new Error('Piper could not turn that line into speech.');
    const chunks = [];
    const gap = new Float32Array(Math.round(voice.sampleRate * 0.085));
    for (let index = 0; index < sentences.length; index++) {
      const ids = sentences[index].phoneme_ids;
      const result = await voice.session.run({
        input: new ort.Tensor(
          'int64',
          BigInt64Array.from(ids, (id) => BigInt(id)),
          [1, ids.length],
        ),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor(
          'float32',
          Float32Array.from([voice.noiseScale, 1, voice.noiseW]),
          [3],
        ),
      });
      chunks.push(result.output.data);
      if (index < sentences.length - 1) chunks.push(gap);
    }
    return floatToWavBuffer(chunks, voice.sampleRate);
  }
}

export function hasWasmSimd() {
  try {
    return WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
      3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ]));
  } catch {
    return false;
  }
}

export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*[-*•][ \t]+/gm, '')
    .replace(/[*_~#>|]+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function floatToWavBuffer(chunks, rate) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const pcm = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    for (let index = 0; index < chunk.length; index++) {
      const sample = Math.max(-1, Math.min(1, chunk[index]));
      pcm[offset++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }
  }
  const buffer = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(buffer);
  const write = (at, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(buffer, 44).set(pcm);
  return buffer;
}
