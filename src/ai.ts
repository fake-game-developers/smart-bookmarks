import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import { agents, localAgent } from './agents.ts';

export interface AiRequest<Schema extends z.ZodType> {
  schema: Schema;
  system: string;
  /** Long material that stays the same between requests, so the provider can cache it. */
  context?: string;
  prompt: string;
}

export interface Ai {
  name: string;
  generate<Schema extends z.ZodType>(request: AiRequest<Schema>): Promise<z.infer<Schema>>;
}

/** An AI failure whose message can be shown to the user. */
export class AiError extends Error {}

/** Returns null when the chosen provider needs an API key and has none. */
export function createAi(env: NodeJS.ProcessEnv): Ai | null {
  const provider = env.AI_PROVIDER || 'claude';
  if (provider === 'claude') {
    return env.ANTHROPIC_API_KEY ? claude(env.ANTHROPIC_API_KEY, env.CLAUDE_MODEL) : null;
  }
  if (provider === 'chatgpt') {
    return env.OPENAI_API_KEY ? chatgpt(env.OPENAI_API_KEY, env.OPENAI_MODEL) : null;
  }
  if (provider === 'claude-code') return localAgent(agents['claude-code'](env.CLAUDE_MODEL), env);
  if (provider === 'codex') return localAgent(agents.codex(env.OPENAI_MODEL), env);
  if (provider === 'opencode') return localAgent(agents.opencode(env.OPENCODE_MODEL), env);
  if (provider === 'custom') {
    if (!env.AI_COMMAND) throw new Error('AI_PROVIDER=custom needs the command to run in AI_COMMAND.');
    return localAgent({ name: 'Your AI command', command: env.AI_COMMAND }, env);
  }
  throw new Error(
    `AI_PROVIDER must be claude, chatgpt, claude-code, codex, opencode or custom, not "${provider}".`,
  );
}

function claude(apiKey: string, model?: string): Ai {
  const client = new Anthropic({ apiKey, timeout: 120_000 });
  return {
    name: 'Claude',
    async generate({ schema, system, context, prompt }) {
      try {
        const response = await client.beta.messages.parse({
          model: model || 'claude-opus-5-6',
          max_tokens: 16_000,
          system: [
            { type: 'text', text: system },
            ...(context
              ? [{ type: 'text' as const, text: context, cache_control: { type: 'ephemeral' as const } }]
              : []),
          ],
          messages: [{ role: 'user', content: prompt }],
          output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
          // If a safety check declines the request, another Claude model answers it instead.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        });
        if (response.stop_reason !== 'end_turn' || response.parsed_output == null) {
          throw new AiError(`Claude gave no usable answer (${response.stop_reason}).`);
        }
        return response.parsed_output;
      } catch (error) {
        throw friendly('Claude', error, Anthropic);
      }
    },
  };
}

function chatgpt(apiKey: string, model?: string): Ai {
  const client = new OpenAI({ apiKey, timeout: 120_000 });
  return {
    name: 'ChatGPT',
    async generate({ schema, system, context, prompt }) {
      try {
        const response = await client.responses.parse({
          model: model || 'gpt-6.3-astra',
          instructions: context ? `${system}\n\n${context}` : system,
          input: prompt,
          reasoning: { effort: 'low' },
          text: { format: zodTextFormat(schema, 'answer') },
        });
        if (response.status !== 'completed' || response.output_parsed == null) {
          throw new AiError(`ChatGPT gave no usable answer (${response.status}).`);
        }
        return response.output_parsed as z.infer<typeof schema>;
      } catch (error) {
        throw friendly('ChatGPT', error, OpenAI);
      }
    },
  };
}

/** Both SDKs name their error classes the same way. */
function friendly(name: string, error: unknown, sdk: typeof Anthropic | typeof OpenAI) {
  if (error instanceof AiError) return error;
  if (error instanceof sdk.AuthenticationError || error instanceof sdk.PermissionDeniedError) {
    return new AiError(`${name} rejected the API key.`, { cause: error });
  }
  if (error instanceof sdk.RateLimitError) {
    return new AiError(`${name}'s usage limit was reached.`, { cause: error });
  }
  if (error instanceof sdk.APIConnectionError) {
    return new AiError(`${name} couldn't be reached.`, { cause: error });
  }
  return new AiError(`${name} couldn't answer.`, { cause: error });
}
