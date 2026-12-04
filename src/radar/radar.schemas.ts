import { z } from 'zod';
import { text } from '../jobs/jobs.schemas.js';
import { BOARD_PROVIDERS, type BoardProvider } from './boards/board-posting.js';
import { BOARD_ERRORS } from './boards/job-boards.js';
import { RADAR_POSTING_STATUSES, type RadarPosting } from './radar-posting.entity.js';
import type { RadarSettings } from './radar-settings.entity.js';
import type { RadarSource } from './radar-source.entity.js';

/** The most companies one user's Radar watches: every check asks each of them. */
export const MAX_RADAR_SOURCES = 100;

/** A company from its careers page (decision 058). The name is the board's unless given. */
export const addSourceSchema = z.strictObject({
  url: z.string().trim().min(1).max(2_000),
  company: text(200),
});
export type AddSourceDto = z.infer<typeof addSourceSchema>;

export const renameSourceSchema = z.strictObject({
  company: z.string().trim().min(1).max(200),
});
export type RenameSourceDto = z.infer<typeof renameSourceSchema>;

export const sourceSchema = z.object({
  id: z.uuid(),
  provider: z.enum(BOARD_PROVIDERS),
  board: z.string(),
  company: z.string(),
  /** The company's careers page on its provider. */
  careersUrl: z.url(),
  lastCheckedAt: z.iso.datetime().nullable(),
  lastError: z.enum(BOARD_ERRORS).nullable(),
  createdAt: z.iso.datetime(),
});
export type SourceResponse = z.infer<typeof sourceSchema>;

/** The careers page a person opens, on the host each provider uses today. */
export function careersUrl(provider: BoardProvider, board: string): string {
  const name = encodeURIComponent(board);
  switch (provider) {
    case 'greenhouse':
      return `https://job-boards.greenhouse.io/${name}`;
    case 'lever':
      return `https://jobs.lever.co/${name}`;
    case 'lever_eu':
      return `https://jobs.eu.lever.co/${name}`;
    case 'ashby':
      return `https://jobs.ashbyhq.com/${name}`;
  }
}

/** The response never carries the owner: the companies a user sees are theirs. */
export function toSourceResponse(source: RadarSource): SourceResponse {
  return {
    id: source.id,
    provider: source.provider,
    board: source.board,
    company: source.company,
    careersUrl: careersUrl(source.provider, source.board),
    lastCheckedAt: source.lastCheckedAt?.toISOString() ?? null,
    lastError: source.lastError,
    createdAt: source.createdAt.toISOString(),
  };
}

/** How a keyword is compared: ignoring case and accents (decision 060). */
export function keywordKey(keyword: string): string {
  return keyword
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Up to 30 words, each up to 50 characters; repeats (ignoring case and accents) are kept once, the first spelling. */
const keywords = z
  .array(z.string().trim().min(1).max(50))
  .max(30)
  .transform((words) =>
    words.filter((word, index) => words.findIndex((w) => keywordKey(w) === keywordKey(word)) === index),
  );

/** The whole filter, replaced on every save (decision 060). */
export const saveSettingsSchema = z.strictObject({
  includeKeywords: keywords,
  excludeKeywords: keywords,
  remoteOnly: z.boolean(),
});
export type SaveSettingsDto = z.infer<typeof saveSettingsSchema>;

export const settingsSchema = z.object({
  includeKeywords: z.array(z.string()),
  excludeKeywords: z.array(z.string()),
  remoteOnly: z.boolean(),
  /** When the user's companies were last checked, or null before the first check (decision 061). */
  lastRunAt: z.iso.datetime().nullable(),
});
export type SettingsResponse = z.infer<typeof settingsSchema>;

/** The filter before the first save: every title, remote or not. */
export const NO_SETTINGS: SettingsResponse = {
  includeKeywords: [],
  excludeKeywords: [],
  remoteOnly: false,
  lastRunAt: null,
};

export function toSettingsResponse(settings: RadarSettings | null): SettingsResponse {
  if (!settings) {
    return NO_SETTINGS;
  }
  return {
    includeKeywords: settings.includeKeywords,
    excludeKeywords: settings.excludeKeywords,
    remoteOnly: settings.remoteOnly,
    lastRunAt: settings.lastRunAt?.toISOString() ?? null,
  };
}

/** What POST /radar/check answers. */
export const checkSummarySchema = z.object({
  checked: z.int(),
  newPostings: z.int(),
  failed: z.int(),
});

/** The most postings GET /radar/postings returns, newest first. */
export const MAX_INBOX = 500;

export const listPostingsQuerySchema = z.strictObject({
  status: z.enum(RADAR_POSTING_STATUSES).default('new'),
});
export type ListPostingsQuery = z.infer<typeof listPostingsQuerySchema>;

/** A posting in the inbox (decision 059). Its description stays out of the list: the job gets it when added. */
export const postingSchema = z.object({
  id: z.uuid(),
  source: z.object({ id: z.uuid(), company: z.string(), provider: z.enum(BOARD_PROVIDERS) }),
  title: z.string(),
  url: z.string().nullable(),
  location: z.string().nullable(),
  remote: z.boolean().nullable(),
  team: z.string().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  firstSeenAt: z.iso.datetime(),
  /** Set when the board no longer lists it. */
  closedAt: z.iso.datetime().nullable(),
  status: z.enum(RADAR_POSTING_STATUSES),
  jobId: z.uuid().nullable(),
  /** Whether one of the user's jobs already has this posting's URL. */
  alreadyInJobs: z.boolean(),
});
export type PostingResponse = z.infer<typeof postingSchema>;

/** `posting.source` must be loaded. */
export function toPostingResponse(posting: RadarPosting, alreadyInJobs: boolean): PostingResponse {
  const source = posting.source!;
  return {
    id: posting.id,
    source: { id: source.id, company: source.company, provider: source.provider },
    title: posting.title,
    url: posting.url,
    location: posting.location,
    remote: posting.remote,
    team: posting.team,
    publishedAt: posting.publishedAt?.toISOString() ?? null,
    firstSeenAt: posting.firstSeenAt.toISOString(),
    closedAt: posting.closedAt?.toISOString() ?? null,
    status: posting.status,
    jobId: posting.jobId,
    alreadyInJobs,
  };
}
