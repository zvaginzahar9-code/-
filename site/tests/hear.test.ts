import { beforeAll, describe, expect, it } from 'vitest';

/** A fake microphone: the test pushes frames of sound into the page's audio processor. */
let proc: { onaudioprocess: ((e: unknown) => void) | null } | null = null;
const RATE = 16_000;
const FRAME = 1024;
class Ctx {
  sampleRate = RATE;
  state = 'running';
  destination = {};
  resume() {}
  close() { return Promise.resolve(); }
  createMediaStreamSource() { return { connect() {} }; }
  createAnalyser() { return { fftSize: 0 }; }
  createGain() { return { gain: { value: 1 }, connect() {} }; }
  createScriptProcessor() {
    proc = { onaudioprocess: null, connect() {}, disconnect() {} } as never;
    return proc;
  }
}

let hearMod: typeof import('../src/assistant/hear');
const sent: number[] = [];
let replies: string[] = [];
beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.AudioContext = Ctx;
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) }, userAgent: 'test' }, configurable: true });
  g.fetch = async (_url: string, init: RequestInit) => {
    sent.push((init.body as Uint8Array).length);
    const text = replies.shift() ?? '';
    return Response.json({ text, lang: 'ru' });
  };
  hearMod = await import('../src/assistant/hear');
});

const frames = async (seconds: number, amp: number) => {
  const n = Math.round((seconds * RATE) / FRAME);
  for (let i = 0; i < n; i++) {
    const buf = new Float32Array(FRAME);
    for (let k = 0; k < FRAME; k++) buf[k] = amp * Math.sin((k * 2 * Math.PI * 220) / RATE) + (Math.random() - 0.5) * 0.002;
    proc!.onaudioprocess!({ inputBuffer: { getChannelData: () => buf } });
    // let replies from the server arrive between frames, as they would in real time
    await new Promise(r => setTimeout(r, 0));
  }
};

describe('listening through the site recognition', () => {
  it('waits through a pause after letter names, cuts speech at pauses and joins the parts', async () => {
    replies = ['траверса тэ эм', 'пятьдесят шесть'];
    const results: unknown[] = [];
    const captions: string[] = [];
    hearMod.hear({ onStart() {}, onInterim: t => captions.push(t), onSpeechEnd() {}, onEnd: r => results.push(r) });
    await new Promise(r => setTimeout(r, 0));
    await frames(0.5, 0); // the room
    await frames(1.2, 0.2); // "траверса тэ эм"
    await frames(1.6, 0); // thinking: more than a plain pause, less than the wait after "эм"
    expect(sent).toHaveLength(1);
    expect(results).toEqual([]);
    expect(captions.at(-1)).toBe('траверса тэ эм');
    await frames(0.8, 0.2); // "пятьдесят шесть"
    await frames(1.0, 0);
    expect(results).toEqual([]); // after a number a unit may follow
    await frames(1.5, 0);
    expect(sent).toHaveLength(2);
    expect(results).toEqual([{ text: 'траверса тэ эм пятьдесят шесть' }]);
  });

  it('«Готово» ends at once with what was said', async () => {
    replies = ['сорок штук'];
    const results: unknown[] = [];
    const l = hearMod.hear({ onStart() {}, onInterim() {}, onSpeechEnd() {}, onEnd: r => results.push(r) });
    await new Promise(r => setTimeout(r, 0));
    await frames(0.3, 0);
    await frames(0.7, 0.2);
    l.stop();
    await new Promise(r => setTimeout(r, 10));
    expect(results).toEqual([{ text: 'сорок штук' }]);
  });

  it('encodes 16 kHz mono WAV', () => {
    const wav = hearMod.encodeWav(new Float32Array(48_000), 48_000);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(16_000);
    expect(wav.length).toBe(44 + 16_000 * 2);
  });
});
