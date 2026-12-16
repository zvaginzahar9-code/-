import type Anthropic from '@anthropic-ai/sdk';
import type { Tool } from '@anthropic-ai/sdk/resources/messages';
import { ProviderError } from './ollama.ts';
import type { ModelClient } from './orchestrator.ts';

/**
 * OpenAI models through the Responses API, behind the same Messages-shaped interface the
 * orchestrator uses for every provider. The answer streams as text; function calls come back
 * as tool_use blocks. A tool result continues the response that asked for it
 * (`previous_response_id`), so the model's own reasoning items need not be sent back.
 */

export interface OpenAIOptions {
  apiKey: string;
  baseUrl?: string;
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
  fetch?: typeof fetch;
}

const MAX_OUTPUT_TOKENS = 2048;

interface StreamEvent {
  type?: string;
  delta?: string;
  item?: { type?: string; call_id?: string; name?: string; arguments?: string };
  response?: { id?: string; status?: string; usage?: { input_tokens?: number; output_tokens?: number }; incomplete_details?: { reason?: string } | null; error?: { code?: string; message?: string } | null };
  error?: { code?: string; message?: string };
  code?: string;
}

const declare = (tools: Tool[]) => tools.map(t => ({ type: 'function', name: t.name, description: t.description ?? '', parameters: t.input_schema, strict: false }));

function classify(status: number): ProviderError {
  if (status === 429) return new ProviderError('rate_limited', 'openai 429');
  if (status === 401 || status === 403) return new ProviderError('provider', `openai ${status}`);
  if (status >= 500) return new ProviderError('unavailable', `openai ${status}`);
  return new ProviderError('provider', `openai ${status}`);
}

export function createOpenAIClient(o: OpenAIOptions): ModelClient {
  const doFetch = o.fetch ?? fetch;
  const base = (o.baseUrl ?? 'https://api.openai.com').replace(/\/+$/, '');
  /** function call id → the response that made it */
  const pending = new Map<string, string>();

  return {
    messages: {
      stream(body, options) {
        const listeners: ((delta: string) => void)[] = [];
        return {
          on(_event, listener) {
            listeners.push(listener);
            return this;
          },
          async finalMessage(): Promise<Anthropic.Message> {
            const timeout = new AbortController();
            let timedOut = false;
            const timer = setTimeout(() => {
              timedOut = true;
              timeout.abort();
            }, options?.timeout ?? 40_000);
            const onAbort = () => timeout.abort();
            options?.signal?.addEventListener('abort', onAbort, { once: true });
            const cancelled = () => options?.signal?.aborted === true;
            // tool_choice none: the model answers with what it has, no tools are offered
            const tools = body.tool_choice?.type === 'none' ? [] : (body.tools ?? []).filter((t): t is Tool => 'input_schema' in t);

            const last = body.messages[body.messages.length - 1];
            const results = typeof last.content === 'string' ? [] : last.content.filter((b): b is Anthropic.ToolResultBlockParam => b.type === 'tool_result');
            const request: Record<string, unknown> = {
              model: body.model,
              instructions: typeof body.system === 'string' ? body.system : '',
              ...(tools.length ? { tools: declare(tools) } : {}),
              stream: true,
              max_output_tokens: Math.min(body.max_tokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
              reasoning: { effort: o.reasoningEffort ?? 'low' },
            };
            if (results.length) {
              const origin = results.map(r => pending.get(r.tool_use_id)).find(Boolean);
              if (!origin) throw new ProviderError('provider', 'a tool result has no response to continue');
              request.previous_response_id = origin;
              request.input = results.map(r => ({ type: 'function_call_output', call_id: r.tool_use_id, output: typeof r.content === 'string' ? r.content : JSON.stringify(r.content ?? '') }));
              // the calls are forgotten only once the response has gone on: a failed request may be sent again
            } else {
              request.input = body.messages.flatMap(m => (typeof m.content === 'string' ? [{ role: m.role, content: m.content }] : []));
            }

            try {
              let res: Response;
              try {
                res = await doFetch(`${base}/v1/responses`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.apiKey}` },
                  body: JSON.stringify(request),
                  signal: timeout.signal,
                  redirect: 'error',
                });
              } catch (e) {
                if (cancelled()) throw e;
                throw new ProviderError(timedOut ? 'timeout' : 'unavailable', 'cannot reach the OpenAI API');
              }
              if (!res.ok || !res.body) throw classify(res.status);

              let id = '';
              let status = '';
              let incomplete = '';
              let usage = { input_tokens: 0, output_tokens: 0 };
              let text = '';
              const calls: { id: string; name: string; args: string }[] = [];
              let failure: string | null = null;

              const handle = (e: StreamEvent) => {
                const kind = e.type ?? '';
                if (e.response?.id) id = e.response.id;
                if (kind === 'response.output_text.delta' && e.delta) {
                  text += e.delta;
                  listeners.forEach(l => l(e.delta!));
                } else if (kind === 'response.output_item.done' && e.item?.type === 'function_call' && e.item.call_id && e.item.name) {
                  calls.push({ id: e.item.call_id, name: e.item.name, args: e.item.arguments ?? '' });
                } else if (kind === 'response.completed' || kind === 'response.incomplete' || kind === 'response.failed') {
                  status = e.response?.status ?? kind.slice('response.'.length);
                  incomplete = e.response?.incomplete_details?.reason ?? '';
                  usage = { input_tokens: e.response?.usage?.input_tokens ?? 0, output_tokens: e.response?.usage?.output_tokens ?? 0 };
                  if (kind === 'response.failed') failure = e.response?.error?.code ?? 'failed';
                } else if (kind === 'error') failure = e.error?.code ?? e.code ?? 'error';
              };

              let buffer = '';
              const decoder = new TextDecoder();
              const reader = res.body.getReader();
              try {
                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
                  const frames = buffer.split('\n\n');
                  buffer = frames.pop() ?? '';
                  for (const frame of frames) {
                    const data = frame.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
                    if (!data || data === '[DONE]') continue;
                    try {
                      handle(JSON.parse(data));
                    } catch {
                      throw new ProviderError('provider', 'malformed event from the OpenAI API');
                    }
                  }
                }
              } catch (e) {
                if (e instanceof ProviderError || cancelled()) throw e;
                throw new ProviderError(timedOut ? 'timeout' : 'unavailable', 'the OpenAI API stopped responding');
              } finally {
                void reader.cancel().catch(() => {});
              }

              const failed = failure as string | null;
              if (failed) throw new ProviderError(failed === 'rate_limit_exceeded' ? 'rate_limited' : 'provider', `openai stream error (${failed})`);
              if (!status) throw new ProviderError('provider', 'the OpenAI API closed the stream without a final status');

              const blocks: unknown[] = [];
              if (text.trim() && !calls.length) blocks.push({ type: 'text', text, citations: null });
              for (const call of calls) {
                let input: unknown = {};
                try {
                  input = call.args.trim() ? JSON.parse(call.args) : {};
                } catch {
                  input = call.args; // the tool refuses it rather than running without conditions
                }
                pending.set(call.id, id);
                blocks.push({ type: 'tool_use', id: call.id, name: call.name, input });
              }
              for (const r of results) pending.delete(r.tool_use_id);
              while (pending.size > 200) pending.delete(pending.keys().next().value!);
              const refused = incomplete === 'content_filter';
              return {
                id: id || 'openai',
                type: 'message',
                role: 'assistant',
                model: body.model,
                content: blocks,
                stop_reason: refused ? 'refusal' : calls.length ? 'tool_use' : status === 'incomplete' ? 'max_tokens' : 'end_turn',
                stop_sequence: null,
                usage,
              } as unknown as Anthropic.Message;
            } finally {
              clearTimeout(timer);
              options?.signal?.removeEventListener('abort', onAbort);
            }
          },
        };
      },
    },
  };
}
