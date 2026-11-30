import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { analysisOutputSchema, type AnalysisOutput } from './analysis-output.schema.js';
import { ANALYSIS_SYSTEM_PROMPT, analysisUserMessage } from './analysis.prompt.js';
import type { AnalysisLanguage } from './analysis.enums.js';

/** Why an analysis could not be made; the service turns each into an HTTP answer. */
export type AnalyzerFailure = 'not_configured' | 'refused' | 'invalid' | 'failed';

export class AnalyzerError extends Error {
  constructor(readonly failure: AnalyzerFailure) {
    super(`Analysis ${failure}`);
  }
}

/** What goes into one analysis. */
export interface AnalyzerInput {
  company: string;
  title: string;
  description: string;
  cv: string;
  language: AnalysisLanguage;
}

/** How long one analysis may take, retries included: the model thinks before it answers. */
const TIMEOUT_MS = 180_000;

/**
 * One call to Claude per analysis (decision 049): the posting and the CV in, an analysis that passed the schema out.
 * The CV and the posting are never logged.
 */
@Injectable()
export class ClaudeAnalyzer {
  private readonly logger = new Logger(ClaudeAnalyzer.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Whether a key is set, so the web app can explain before the user tries. Read on every call, never cached. */
  isConfigured(): boolean {
    return Boolean(this.config.get('ANTHROPIC_API_KEY', { infer: true }));
  }

  async analyze(input: AnalyzerInput): Promise<{ output: AnalysisOutput; model: string }> {
    const apiKey = this.config.get('ANTHROPIC_API_KEY', { infer: true });
    if (!apiKey) {
      throw new AnalyzerError('not_configured');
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
        output_config: { effort: 'high', format: betaZodOutputFormat(analysisOutputSchema) },
        system: ANALYSIS_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: analysisUserMessage(input) }],
      });
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        this.logger.warn(`The Claude API failed: ${error.status ?? 'no response'} ${error.name}`);
        throw new AnalyzerError('failed');
      }
      throw error;
    }

    if (message.stop_reason === 'refusal') {
      this.logger.warn(`The model declined the analysis: ${message.stop_details?.category ?? 'no category'}`);
      throw new AnalyzerError('refused');
    }
    if (message.stop_reason !== 'end_turn') {
      this.logger.warn(`The analysis stopped early: ${message.stop_reason}`);
      throw new AnalyzerError('invalid');
    }
    const output = parseOutput(message);
    if (!output) {
      this.logger.warn('The analysis did not pass the schema');
      throw new AnalyzerError('invalid');
    }
    return { output, model: message.model };
  }
}

/** The answer's text, held to the schema; null when it is not JSON or does not pass. */
function parseOutput(message: Anthropic.Beta.BetaMessage): AnalysisOutput | null {
  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  try {
    const result = analysisOutputSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
