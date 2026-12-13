import { type Lang } from './lang';
import { holdMs } from './turn';
import type { ListenError, ListenHandlers, Listener } from './voice';

/**
 * Listening through the site's own speech recognition (/api/stt, Gemini Transcribe). Used when
 * the server has it configured; otherwise the browser's recognition is used (voice.ts).
 *
 * The microphone is read here, in the page. A small voice-activity detector (loudness against an
 * adaptive noise floor) cuts the speech at pauses; every stretch of speech goes to the server as
 * soon as it ends, so while the visitor goes on talking the earlier words are already being
 * transcribed. The turn ends when the pause after the last words is long enough for how they end
 * (turn.ts) — after a number, a preposition or "э-э" the assistant waits longer — or when the
 * visitor presses «Готово». Audio leaves the page only as these stretches of speech.
 */

let available: Promise<boolean> | null = null;
/** whether /api/stt is configured; asked once per page */
export const sttAvailable = () =>
  (available ??= fetch('/api/stt', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : { configured: false }))
    .then((d: { configured?: boolean }) => d.configured === true)
    .catch(() => false));

const TARGET_RATE = 16_000;
/** a pause this long closes a stretch of speech and sends it */
const CUT_MS = 650;
/** audio kept before the first loud frame, so soft first sounds are not lost */
const PREROLL_MS = 300;
/** a stretch is cut at the next quiet frame once it is this long */
const MAX_SEGMENT_MS = 20_000;
const NO_SPEECH_MS = 10_000;
const MAX_TURN_MS = 90_000;

/** 16 kHz 16-bit mono WAV from float samples at `rate` */
export function encodeWav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const ratio = rate / TARGET_RATE;
  const n = Math.max(0, Math.floor(samples.length / ratio));
  const out = new Uint8Array(new ArrayBuffer(44 + n * 2));
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, TARGET_RATE, true);
  v.setUint32(28, TARGET_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // average over the source samples this output sample covers (a simple low-pass)
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let k = from; k < to && k < samples.length; k++) sum += samples[k];
    const x = Math.max(-1, Math.min(1, sum / (to - from)));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return out;
}

export function hear(h: ListenHandlers & { onLang?(lang: Lang): void }): Listener {
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let proc: ScriptProcessorNode | null = null;
  let ended = false;
  let stopped = false;
  let cancelled = false;

  const chunks: Float32Array[] = [];
  let total = 0; // samples received
  let rate = 48_000;
  let noise = 0.004;
  let loudRun = 0;
  let lastVoice = -1; // sample index of the last loud frame
  let segStart = -1; // start of the stretch being spoken, or -1
  let cutUntil = 0; // samples before this were already sent
  let heardAny = false;

  let seq = 0;
  const texts: string[] = [];
  const langs: (Lang | null)[] = [];
  let pending = 0;
  let failures = 0;
  let lastError: ListenError | null = null;
  const fetches = new Set<AbortController>();

  const ms = (samples: number) => (samples / rate) * 1000;
  const transcript = () => texts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const show = () => h.onInterim(`${transcript()}${segStart >= 0 ? ' …' : ''}`.trim());

  const release = () => {
    fetches.forEach(a => a.abort());
    fetches.clear();
    proc?.disconnect();
    proc = null;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    void ctx?.close().catch(() => {});
    ctx = null;
  };
  const end = (result: { text: string } | { error: ListenError }) => {
    if (ended) return;
    ended = true;
    release();
    const counted = new Map<Lang, number>();
    langs.forEach(l => l && counted.set(l, (counted.get(l) ?? 0) + 1));
    const lang = [...counted].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (lang && 'text' in result && result.text) h.onLang?.(lang);
    h.onEnd(result);
  };
  const finish = () => {
    if (ended || pending) return; // the last stretches are still being transcribed
    const text = transcript();
    if (text) return end({ text });
    end({ error: failures && lastError ? lastError : 'no-speech' });
  };

  const slice = (from: number, to: number) => {
    const out = new Float32Array(Math.max(0, to - from));
    let at = 0;
    for (const c of chunks) {
      const s = at;
      at += c.length;
      if (at <= from) continue;
      if (s >= to) break;
      const a = Math.max(from, s) - s;
      const b = Math.min(to, at) - s;
      out.set(c.subarray(a, b), Math.max(0, s + a - from));
    }
    return out;
  };

  const send = (from: number, to: number) => {
    const id = seq++;
    texts[id] = '';
    const body = encodeWav(slice(from, to), rate);
    if (body.length < 44 + 16_000 * 0.25 * 2) return; // under a quarter second: a click, not speech
    pending++;
    const ctrl = new AbortController();
    fetches.add(ctrl);
    fetch('/api/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body, signal: ctrl.signal })
      .then(async res => {
        if (!res.ok) {
          lastError = res.status === 429 || res.status >= 500 ? 'network' : 'failed';
          throw new Error(String(res.status));
        }
        const data = (await res.json()) as { text?: string; lang?: Lang | null };
        texts[id] = (data.text ?? '').trim();
        langs[id] = data.lang ?? null;
      })
      .catch(() => {
        if (!cancelled) failures++;
      })
      .finally(() => {
        fetches.delete(ctrl);
        pending--;
        if (ended) return;
        show();
        if (stopped) finish();
      });
  };

  /** closes the stretch being spoken and sends it */
  const cut = (to: number) => {
    if (segStart < 0) return;
    const from = Math.max(cutUntil, segStart);
    segStart = -1;
    cutUntil = to;
    send(from, to);
    h.onSpeechEnd();
    show();
  };

  const onFrame = (frame: Float32Array) => {
    if (ended) return;
    chunks.push(frame);
    const start = total;
    total += frame.length;
    // the whole turn is kept (at most 90 s, about 17 MB at 48 kHz): stretches are cut from it by index
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    const threshold = Math.max(0.01, noise * 3);
    if (rms > threshold) {
      loudRun++;
      if (loudRun >= 3) {
        lastVoice = total;
        if (segStart < 0) {
          segStart = Math.max(cutUntil, start - frame.length * 3 - Math.round((rate * PREROLL_MS) / 1000));
          heardAny = true;
          show();
        }
      }
    } else {
      loudRun = 0;
      noise = noise * 0.95 + rms * 0.05; // the noise floor follows the room
    }

    const quiet = lastVoice < 0 ? ms(total) : ms(total - lastVoice);
    if (segStart >= 0 && quiet >= CUT_MS) cut(lastVoice + Math.round((rate * 250) / 1000));
    else if (segStart >= 0 && ms(total - segStart) > MAX_SEGMENT_MS && rms <= threshold) cut(total);

    if (!heardAny && ms(total) > NO_SPEECH_MS) return end({ error: 'no-speech' });
    if (ms(total) > MAX_TURN_MS) {
      stopped = true;
      cut(total);
      return finish();
    }
    // the end of the turn: a long enough pause, and every stretch transcribed
    if (heardAny && segStart < 0 && !pending && quiet >= holdMs(transcript())) {
      stopped = true;
      finish();
    }
  };

  (async () => {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !Ctor) return end({ error: 'unsupported' });
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      return end({ error: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no-mic' : 'failed' });
    }
    if (cancelled || ended) return release();
    try {
      ctx = new Ctor();
      if (ctx.state === 'suspended') await ctx.resume();
      rate = ctx.sampleRate;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      proc = ctx.createScriptProcessor(1024, 1, 1);
      proc.onaudioprocess = e => onFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
      source.connect(proc);
      // the processor runs only while connected to the output; it writes silence there
      const mute = ctx.createGain();
      mute.gain.value = 0;
      proc.connect(mute);
      mute.connect(ctx.destination);
      h.onStart(analyser);
    } catch {
      end({ error: 'failed' });
    }
  })();

  return {
    stop() {
      if (ended) return;
      stopped = true;
      cut(total);
      finish();
    },
    cancel() {
      cancelled = true;
      end({ text: '' });
    },
  };
}
