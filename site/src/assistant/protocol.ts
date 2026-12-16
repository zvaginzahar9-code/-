/**
 * Wire protocol between the browser and /api/chat. Types only: shared by the
 * serverless function (api/) and the assistant UI (src/assistant/).
 */

export const SECTIONS = ['top', 'production', 'catalog', 'items', 'experience', 'request', 'contacts'] as const;
export type SectionId = (typeof SECTIONS)[number];

export const VOLTAGES = [35, 110, 220, 330, 500] as const;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  /** a user turn dictated by voice: speech recognition may have misheard marks and numbers */
  spoken?: boolean;
}
export interface ChatRequest {
  messages: ChatTurn[];
  /** the language of the page: answers to messages without words of their own ("П110-2") follow it */
  lang?: 'ru' | 'kk' | 'en';
}

/** A catalogue record as shown in a product card. `null` means the catalogue has no value. */
export interface ProductCard {
  slug: string;
  mark: string;
  kv: number;
  H: number;
  h: number | null;
  L: number | null;
  mass: number | null;
  wire: string | null;
  project: string | null;
  /** tower-only drawing, relative to the site root */
  image: string;
  /** a caveat recorded with the source data, shown next to the value it concerns */
  note?: string;
}
export interface ProductDetails extends ProductCard {
  specs: { label: string; value: string }[];
}
export interface CompareRow {
  label: string;
  /** one value per compared tower; null = not given in the catalogue */
  values: (string | null)[];
  differs: boolean;
}

/**
 * Any product of the site: a tower of the lineup or a product of the «Изделия» section.
 * Only what the catalogue states; `null` means the catalogue has no value.
 */
export interface GoodCard {
  slug: string;
  kind: 'tower' | 'item';
  mark: string;
  name: string;
  /** catalogue section the product is in */
  group: string;
  /** preview picture relative to the site root, or null */
  image: string | null;
  /** the picture shows the product type, not this mark's drawing */
  illustration: boolean;
  mass: number | null;
  H: number | null;
  doc: string | null;
}
export interface GoodDetails extends GoodCard {
  specs: { label: string; value: string }[];
  note: string | null;
}
/** how a found product relates to what was asked: the exact mark, a mark of the named family, a near spelling, or a name match */
export type MatchKind = 'exact' | 'family' | 'fuzzy' | 'words';

/** Things the page does on the assistant's behalf. Each one is validated on the server. */
export type UiAction =
  | { kind: 'open_tower'; slug: string; mark: string }
  | { kind: 'open_item'; slug: string; mark: string }
  | { kind: 'section'; section: SectionId }
  | { kind: 'filter'; kv: number | null; query: string | null; view: 'line' | 'table' | null }
  | { kind: 'compare'; slugs: string[]; marks: string[] }
  /** the «Изделия» section opened on a category tab and, if given, one series (ids of products.json) */
  | { kind: 'items'; cat: string; group: string | null; label: string }
  /**
   * scroll to a place in the page's text and mark it: the block `sel`[`n`] inside the section that
   * holds the element #`anchor`, or the whole section when `sel` is null (server/site-text.ts)
   */
  | { kind: 'spot'; anchor: string; sel: string | null; n: number; label: string };

export interface InquiryItem {
  slug: string;
  mark: string;
  /** product name as on the site; older drafts (towers only) may lack it */
  name?: string;
  quantity: number | null;
  /** шт, комплект, т, кг, м; null = pieces by default */
  unit?: string | null;
}
export interface InquiryDraft {
  items: InquiryItem[];
  note: string | null;
}

export type ErrorCode = 'not_configured' | 'rate_limited' | 'bad_request' | 'provider' | 'unavailable' | 'timeout' | 'forbidden';

export type ServerEvent =
  | { t: 'status'; phase: 'thinking' | 'tool'; label?: string }
  | { t: 'text'; d: string }
  /** the answer text streamed so far failed the server's fact check and is withdrawn; a replacement follows */
  | { t: 'retract' }
  | { t: 'products'; items: ProductCard[]; total: number }
  | { t: 'details'; item: ProductDetails }
  /** products of any kind found for what the visitor named; ambiguous = the assistant must ask which one */
  | { t: 'goods'; items: (GoodCard & { match: MatchKind })[]; total: number; ambiguous: boolean }
  | { t: 'good'; item: GoodDetails }
  | { t: 'compare'; items: ProductCard[]; rows: CompareRow[] }
  | { t: 'action'; action: UiAction }
  | { t: 'inquiry'; draft: InquiryDraft }
  | { t: 'done'; stop: 'end' | 'max_tokens' | 'refusal' | 'limit' }
  | { t: 'error'; code: ErrorCode; message: string };

export const LIMITS = {
  maxTurns: 24,
  maxUserChars: 1500,
  maxAssistantChars: 4000,
  maxTotalChars: 24000,
} as const;

export type LineStatus = 'found' | 'choose' | 'missing';

export interface SpecCandidate {
  slug: string;
  mark: string;
  name: string;
  group: string;
}

/** One line of a buyer's list checked against the catalogue (server/spec.ts). */
export interface SpecLine {
  /** the line as it was in the file */
  source: string;
  status: LineStatus;
  /** the product when it is certain */
  slug: string | null;
  mark: string | null;
  name: string | null;
  /** for `choose`: the products the line may mean, best first */
  candidates: SpecCandidate[];
  quantity: number | null;
  unit: string | null;
}
