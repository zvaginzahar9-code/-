import { handleSpec } from './spec-handler.ts';

/** Vercel Function entry: a buyer's list → catalogue positions (see spec-handler.ts). */
export default {
  fetch: (request: Request) => handleSpec(request),
};
