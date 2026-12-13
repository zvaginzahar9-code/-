import { handleStt } from './stt.ts';

/** Vercel Function entry: speech to text for the assistant's microphone (see stt.ts). */
export default {
  fetch: (request: Request) => handleStt(request),
};
