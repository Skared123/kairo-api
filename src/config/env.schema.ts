import { z } from 'zod';

/**
 * Environment variables the API reads, validated once at startup by ConfigModule.
 * A plain object, not strictObject: the process environment always carries unrelated variables (PATH, HOME...).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
  /**
   * Origin of kairo-web. The only origin CORS allows, and trusted for cookie requests by the CSRF check and the
   * session cookie. Must be a bare origin, as browsers send it in the Origin header.
   */
  WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine((url) => new URL(url).origin === url, 'must be an origin like http://localhost:3000, with no path')
    .default('http://localhost:3000'),
  /**
   * Key for the Claude API (decision 049). Optional: without it, AI analysis is off and the rest of Kairo works.
   * An empty value counts as unset.
   */
  ANTHROPIC_API_KEY: z.preprocess((value) => (value === '' ? undefined : value), z.string().trim().min(1).optional()),
  /** The model that analyzes postings. */
  ANTHROPIC_MODEL: z.string().trim().min(1).default('claude-opus-5-5'),
  /**
   * Where the Claude API lives. Unset in normal use; the end-to-end tests point it at their fake server
   * (decision 050).
   */
  ANTHROPIC_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Where the Radar reads each provider's public job boards. Unset in normal use (the public APIs); the end-to-end
   * tests point them at their fake boards (decision 062).
   */
  RADAR_GREENHOUSE_URL: z.url({ protocol: /^https?$/ }).optional(),
  RADAR_LEVER_URL: z.url({ protocol: /^https?$/ }).optional(),
  RADAR_LEVER_EU_URL: z.url({ protocol: /^https?$/ }).optional(),
  RADAR_ASHBY_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** The Radar's daily check (decision 061). On unless set to false, as the end-to-end tests do. */
  RADAR_AUTO_CHECK: z
    .enum(['true', 'false'], { error: 'must be true or false' })
    .default('true')
    .transform((value) => value === 'true'),
});

export type Env = z.infer<typeof envSchema>;
