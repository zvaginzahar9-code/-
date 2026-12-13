import { handleLead } from './lead.ts';

/** Vercel Function entry: requests for a quote to the sales department (see lead.ts). */
export default {
  fetch: (request: Request) => handleLead(request),
};
