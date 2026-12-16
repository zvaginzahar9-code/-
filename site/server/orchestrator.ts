import Anthropic from '@anthropic-ai/sdk';
import type { ChatTurn, ServerEvent } from '../src/assistant/protocol.ts';
import { detectLang } from '../src/assistant/lang.ts';
import { CUT_OUT, checkAnswer, quotesInstructions, safeAnswer, sanitizeCall, withoutSentences } from './guard.ts';
import { ProviderError } from './ollama.ts';
import { SYSTEM_PROMPT } from './prompt.ts';
import { instantGoods, runTool, toolDefinitions, toolLabel } from './tools.ts';
import type { Lang } from '../src/assistant/lang.ts';

/** Conversation loop: model → tools → model, with hard limits on rounds, calls and time. */

export const TURN_LIMITS = {
  /** model requests per user message; the last one is made without tools, for the answer */
  maxRounds: 8,
  /** tool calls per user message (one round may make several: a list of positions is looked up at once) */
  maxToolCalls: 16,
  /** one model request, ms */
  requestTimeoutMs: 40_000,
  /** the whole turn, ms (the function itself is capped at 60 s in vercel.json) */
  turnTimeoutMs: 52_000,
  maxOutputTokens: 4000,
} as const;

/** The slice of the SDK the loop uses; tests pass a scripted double. */
export interface ModelClient {
  messages: {
    stream(body: Anthropic.MessageStreamParams, options?: { signal?: AbortSignal; timeout?: number }): {
      on(event: 'text', listener: (delta: string) => void): unknown;
      finalMessage(): Promise<Anthropic.Message>;
    };
  };
}

/** below this much time left, the next round is the last one, made without tools */
const FINAL_RESERVE_MS = 12_000;
/** pause before asking an overloaded cloud model once more */
const RETRY_PAUSE_MS = 1_200;

export type TurnLimits = { -readonly [K in keyof typeof TURN_LIMITS]: number };

export interface TurnOptions {
  client: ModelClient;
  /** overrides for slower providers */
  limits?: Partial<TurnLimits>;
  model: string;
  effort: 'low' | 'medium' | 'high';
  history: ChatTurn[];
  /** the language of the page; a message without words of its own ("П110-2") is answered in it */
  pageLang?: Lang | null;
  /** show a product the message names before the model is asked (default: on) */
  instant?: boolean;
  emit: (event: ServerEvent) => void;
  signal?: AbortSignal;
  now?: () => number;
}

export interface TurnReport {
  rounds: number;
  tools: string[];
  stop: string;
  /** kinds of unsupported statements the fact check found (the answer was replaced) */
  withdrawn: string[];
  /** where the time went: one entry per model request and per tool call, in order */
  steps: Record<string, string | number>[];
  inputTokens: number;
  outputTokens: number;
}

/** Catalogue data comes back in Russian, which pulls small models into Russian: the last message says which language to answer in. */
export const LANG_NOTE: Partial<Record<string, string>> = {
  en: '[Interface: the visitor writes in English. Answer in English; keep product marks in Cyrillic as in the catalogue]',
  kk: '[Интерфейс: келуші қазақша жазады. Қазақша жауап беріңіз; марка атауларын каталогтағыдай кириллицамен жазыңыз]',
};
/** put before a dictated message: the model then reads marks and numbers in it with care */
export const SPOKEN_NOTE = '[Интерфейс: сообщение надиктовано голосом и распознано автоматически — в марках и числах возможны ошибки распознавания]';
/** tells the model that the server already looked up the product named in the message and showed its cards */
export const instantNote = (result: string) =>
  `[Интерфейс: сайт уже выполнил find_products по этому сообщению и показал пользователю карточки. Не вызывай find_products повторно для того же. Результат: ${result}]`;

export async function runTurn(o: TurnOptions): Promise<TurnReport> {
  const now = o.now ?? Date.now;
  const started = now();
  const limits = { ...TURN_LIMITS, ...o.limits };
  const lastAt = o.history.map(m => m.role).lastIndexOf('user');
  const messages: Anthropic.MessageParam[] = o.history.map((m, i) => {
    const notes = [m.spoken ? SPOKEN_NOTE : '', i === lastAt ? (LANG_NOTE[detectLang(m.content) ?? o.pageLang ?? 'ru'] ?? '') : ''].filter(Boolean);
    return { role: m.role, content: notes.length ? `${notes.join('\n')}\n${m.content}` : m.content };
  });
  const report: TurnReport = { rounds: 0, tools: [], stop: 'end', withdrawn: [], steps: [], inputTokens: 0, outputTokens: 0 };
  const seen = new Set<string>();
  /** the longest model request of this turn, ms: what the last round must leave room for */
  let slowest = 0;
  // what the fact check needs at the end of the turn
  let answer = '';
  const toolResults: string[] = [];
  const actions = new Map<string, boolean>(); // page-action tool → did it succeed
  let cards = false;
  const ACTIONS = ['open_product_sheet', 'go_to_section', 'filter_catalog', 'open_comparison'];
  // tools that act on the page only when asked to show (show_on_page: true)
  const SHOWING = ['search_site', 'browse_catalog'];
  // the same set of product cards is shown once per turn, however many times it is found
  const shownGoods = new Set<string>();
  const show = (event: ServerEvent) => {
    if (event.t === 'goods' && event.items.length) {
      const key = event.items.map(i => i.slug).sort().join(' ');
      if (shownGoods.has(key)) return;
      shownGoods.add(key);
    }
    o.emit(event);
  };

  // the instant answer: a named mark is shown before the model is even asked
  const lastUser = lastAt >= 0 ? o.history[lastAt].content : '';
  const instantAt = performance.now();
  const instant = o.instant === false ? null : instantGoods(lastUser);
  if (instant) {
    const content = JSON.stringify(instant.outcome.result);
    instant.outcome.events?.forEach(show);
    cards = true;
    seen.add(`find_products:${JSON.stringify(instant.input)}`);
    report.tools.push('find_products');
    report.steps.push({ step: 'instant', name: 'find_products', ms: Math.round((performance.now() - instantAt) * 100) / 100 });
    toolResults.push(content);
    const m = messages[lastAt];
    const own = o.history[lastAt].content;
    const text = m.content as string;
    m.content = `${text.slice(0, text.length - own.length)}${instantNote(content)}\n${own}`;
  }

  /** Withdraws an answer that states things nothing supports, and says only what is certain. */
  const verify = () => {
    const failedActions = [...actions].filter(([, ok]) => !ok).map(([name]) => name);
    const pageActed = [...actions.values()].some(Boolean);
    const violations = checkAnswer({ text: answer, history: o.history, toolResults, failedActions, pageActed });
    if (!violations.length) return;
    report.withdrawn = [...new Set(violations.map(v => v.kind))];
    o.emit({ t: 'retract' });
    // a sentence about a page action that never happened, or a service line, is taken out; the rest of the answer stands
    if (violations.every(v => CUT_OUT.includes(v.kind))) {
      const rest = withoutSentences(answer, violations.map(v => v.what));
      if (rest) {
        o.emit({ t: 'text', d: rest });
        return;
      }
    }
    const lastUser = [...o.history].reverse().find(m => m.role === 'user')?.content ?? '';
    o.emit({ t: 'text', d: safeAnswer(violations, { cards, failedAction: failedActions.length > 0 }, detectLang(lastUser) ?? o.pageLang ?? 'ru') });
  };

  const finish = (stop: 'end' | 'max_tokens' | 'refusal' | 'limit') => {
    report.stop = stop;
    o.emit({ t: 'done', stop });
    return report;
  };

  while (true) {
    if (o.signal?.aborted) {
      report.stop = 'aborted';
      return report;
    }
    const left = limits.turnTimeoutMs - (now() - started);
    if (report.rounds >= limits.maxRounds || left < 3000) return finish('limit');
    report.rounds++;
    // the last round: steps or time are running out, so the model answers with what it has instead
    // of starting what it cannot finish. Time is judged by the slowest round of this turn.
    const final = report.rounds === limits.maxRounds || left < Math.max(FINAL_RESERVE_MS, slowest * 2);
    o.emit({ t: 'status', phase: 'thinking' });

    // lets the turn stop the model the moment it starts reciting its instructions
    const cut = new AbortController();
    const onOuterAbort = () => cut.abort();
    o.signal?.addEventListener('abort', onOuterAbort, { once: true });
    let leaked = false;
    const request = () => o.client.messages.stream(
      {
        model: o.model,
        max_tokens: limits.maxOutputTokens,
        system: SYSTEM_PROMPT,
        tools: toolDefinitions,
        ...(final ? { tool_choice: { type: 'none' as const } } : {}),
        messages,
        output_config: { effort: o.effort },
        cache_control: { type: 'ephemeral' },
      },
      { signal: cut.signal, timeout: Math.min(limits.requestTimeoutMs, limits.turnTimeoutMs - (now() - started)) },
    );
    const said = answer.length;
    const listen = (stream: ReturnType<typeof request>) => {
      stream.on('text', d => {
        if (leaked) return;
        answer += d;
        if (quotesInstructions(answer)) {
          leaked = true;
          cut.abort();
          return;
        }
        o.emit({ t: 'text', d });
      });
      return stream;
    };
    const asked = now();
    let message: Anthropic.Message;
    try {
      try {
        message = await listen(request()).finalMessage();
      } catch (e) {
        // a cloud model that is overloaded for a moment (503) is asked once more, if it has not
        // started answering and the turn has time for it; the visitor sees only a longer wait
        const busy = e instanceof ProviderError && e.status !== undefined && e.status >= 500 && e.code !== 'timeout';
        if (!busy || leaked || answer.length !== said || o.signal?.aborted || limits.turnTimeoutMs - (now() - started) < FINAL_RESERVE_MS) throw e;
        report.steps.push({ step: 'retry', ms: now() - asked, status: (e as ProviderError).status ?? 0 });
        await new Promise(r => setTimeout(r, RETRY_PAUSE_MS));
        message = await listen(request()).finalMessage();
      }
    } catch (e) {
      if (!leaked) throw e;
      // generation was cut off on purpose: withdraw what was shown and say only what is certain
      report.steps.push({ step: 'model', ms: now() - asked, cut: 'instructions' });
      verify();
      return finish('end');
    } finally {
      o.signal?.removeEventListener('abort', onOuterAbort);
    }
    if (leaked) {
      verify();
      return finish('end');
    }
    slowest = Math.max(slowest, now() - asked);
    const timings = (message as { timings?: Record<string, string | number>[] }).timings;
    if (timings?.length) report.steps.push(...timings);
    else report.steps.push({ step: 'model', ms: now() - asked, inTokens: message.usage?.input_tokens ?? 0, outTokens: message.usage?.output_tokens ?? 0 });
    report.inputTokens += message.usage?.input_tokens ?? 0;
    report.outputTokens += message.usage?.output_tokens ?? 0;

    if (message.stop_reason === 'refusal') {
      verify();
      return finish('refusal');
    }
    const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    // a tool call cut off by the token limit is never run
    if (message.stop_reason === 'max_tokens') {
      verify();
      return finish('max_tokens');
    }
    if (message.stop_reason !== 'tool_use' || !calls.length) {
      verify();
      return finish('end');
    }
    // the last round was to answer: a model that asks for tools all the same is not given them
    if (final) {
      verify();
      return finish(answer.trim() ? 'end' : 'limit');
    }
    // text written before a tool call is a preamble, not the answer
    if (answer) {
      answer = '';
      o.emit({ t: 'retract' });
    }

    messages.push({ role: 'assistant', content: message.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      const key = `${call.name}:${JSON.stringify(call.input)}`;
      let outcome;
      if (report.tools.length >= limits.maxToolCalls) {
        outcome = { result: { error: 'Лимит действий на один запрос исчерпан. Ответь пользователю тем, что уже известно.' }, isError: true };
      } else if (seen.has(key)) {
        outcome = { result: { error: 'Этот вызов уже выполнен в текущем запросе — используй полученный результат.' }, isError: true };
      } else {
        seen.add(key);
        report.tools.push(call.name);
        o.emit({ t: 'status', phase: 'tool', label: toolLabel(call.name) });
        // arguments the model added on its own are removed before the tool runs
        const clean = sanitizeCall(call.name, call.input, o.history);
        const ranAt = performance.now();
        outcome = runTool(call.name, clean.input);
        report.steps.push({ step: 'tool', name: call.name, ms: Math.round((performance.now() - ranAt) * 100) / 100 });
        if (clean.dropped.length && outcome.result && typeof outcome.result === 'object') {
          outcome.result = { ...(outcome.result as object), ignored_arguments: clean.dropped };
        }
        outcome.events?.forEach(show);
        // the latest attempt decides; a search that was to show its find and found nothing failed to show it
        const showing = SHOWING.includes(call.name) && (call.input as { show_on_page?: unknown })?.show_on_page === true;
        if (ACTIONS.includes(call.name) || showing) actions.set(call.name, !outcome.isError && (!showing || !!outcome.events?.length));
        if (outcome.events?.some(e => (e.t === 'products' && e.items.length > 0) || e.t === 'details' || e.t === 'compare')) cards = true;
      }
      const content = JSON.stringify(outcome.result);
      toolResults.push(content);
      results.push({ type: 'tool_result', tool_use_id: call.id, content, ...(outcome.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
  }
}
