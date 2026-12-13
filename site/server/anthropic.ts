import Anthropic from '@anthropic-ai/sdk';
import type { ModelClient } from './orchestrator.ts';

/**
 * The Claude client for the assistant. The orchestrator speaks the Messages API already; this
 * adds what each current model needs on top of it:
 *  - server-side refusal fallbacks (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`):
 *    if the model declines a request on a safety policy, the API re-runs it on a fallback model
 *    inside the same call, instead of the visitor getting no answer;
 *  - for Claude Sonnet 5.5, thinking off between tool calls (`between_tools`): a catalogue
 *    assistant gains nothing from long reasoning and the visitor waits less;
 *  - for Claude Haiku 5.5, thinking off.
 * Claude Opus 5.5 always thinks adaptively; only `effort` controls it there.
 */

/** models that take `fallbacks: "default"` */
const FALLBACK_MODELS = /^claude-(?:fable-5|mythos-5|opus-5|sonnet-5-5)/;

export function anthropicExtras(model: string): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  if (model.startsWith('claude-sonnet-5-5')) extras.thinking = { type: 'between_tools' };
  else if (model.startsWith('claude-haiku-5-5')) extras.thinking = { type: 'disabled' };
  if (FALLBACK_MODELS.test(model)) {
    extras.betas = ['server-side-fallback-2026-07-01'];
    extras.fallbacks = 'default';
  }
  return extras;
}

export function createAnthropicClient(o: { apiKey: string; sdk?: Pick<Anthropic, 'beta'> }): ModelClient {
  const sdk = o.sdk ?? new Anthropic({ apiKey: o.apiKey, maxRetries: 1 });
  return {
    messages: {
      stream(body, options) {
        const params = { ...body, ...anthropicExtras(body.model) };
        // the beta endpoint carries the fallback parameter; its messages have the same shape
        return sdk.beta.messages.stream(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming, options) as unknown as ReturnType<ModelClient['messages']['stream']>;
      },
    },
  };
}
