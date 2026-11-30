import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { z } from 'zod';
import type { Env } from '../config/env.schema.js';

/** Why Claude gave no valid answer; each feature turns it into its own HTTP answer. */
export type ClaudeFailure = 'not_configured' | 'refused' | 'invalid' | 'failed';

export class ClaudeError extends Error {
  constructor(readonly failure: ClaudeFailure) {
    super(`Claude ${failure}`);
  }
}

/** How long one call may take, retries included: the model thinks before it answers. */
const TIMEOUT_MS = 180_000;

/**
 * One call to Claude with a structured output (decision 049), shared by every AI feature: the answer must end
 * normally and pass the zod schema, limits included, or nothing comes back. The model's answer is untrusted input
 * (CLAUDE.md, hard rules). What goes in is never logged.
 */
@Injectable()
export class Claude {
  private readonly logger = new Logger(Claude.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Whether a key is set, so the web app can explain before the user tries. Read on every call, never cached. */
  isConfigured(): boolean {
    return Boolean(this.config.get('ANTHROPIC_API_KEY', { infer: true }));
  }

  async generate<Schema extends z.ZodType>({
    schema,
    system,
    user,
  }: {
    schema: Schema;
    system: string;
    user: string;
  }): Promise<{ output: z.infer<Schema>; model: string }> {
    const apiKey = this.config.get('ANTHROPIC_API_KEY', { infer: true });
    if (!apiKey) {
      throw new ClaudeError('not_configured');
    }
    const client = new Anthropic({
      apiKey,
      baseURL: this.config.get('ANTHROPIC_BASE_URL', { infer: true }),
      timeout: TIMEOUT_MS,
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await client.beta.messages.create({
        model: this.config.get('ANTHROPIC_MODEL', { infer: true }),
        max_tokens: 16_000,
        // A model that declines for policy reasons hands the request to its default fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: betaZodOutputFormat(schema) },
        system,
        messages: [{ role: 'user', content: user }],
      });
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        this.logger.warn(`The Claude API failed: ${error.status ?? 'no response'} ${error.name}`);
        throw new ClaudeError('failed');
      }
      throw error;
    }

    if (message.stop_reason === 'refusal') {
      this.logger.warn(`The model declined: ${message.stop_details?.category ?? 'no category'}`);
      throw new ClaudeError('refused');
    }
    if (message.stop_reason !== 'end_turn') {
      this.logger.warn(`The answer stopped early: ${message.stop_reason}`);
      throw new ClaudeError('invalid');
    }
    const output = parseOutput(message, schema);
    if (output === undefined) {
      this.logger.warn('The answer did not pass the schema');
      throw new ClaudeError('invalid');
    }
    return { output, model: message.model };
  }
}

/** The answer's text, held to the schema; undefined when it is not JSON or does not pass. */
function parseOutput<Schema extends z.ZodType>(
  message: Anthropic.Beta.BetaMessage,
  schema: Schema,
): z.infer<Schema> | undefined {
  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  try {
    const result = schema.safeParse(JSON.parse(text));
    return result.success ? (result.data as z.infer<Schema>) : undefined;
  } catch {
    return undefined;
  }
}
