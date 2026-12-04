/** The job boards the Radar reads (decision 058); `lever_eu` is Lever's EU region, with its own hosts (decision 072). */
export const BOARD_PROVIDERS = ['greenhouse', 'lever', 'lever_eu', 'ashby'] as const;
export type BoardProvider = (typeof BOARD_PROVIDERS)[number];

/** A published posting, as every provider's answer is turned into (docs/design/v0.8-radar.md). */
export interface BoardPosting {
  /** The posting's id on its board: stable across checks, so a posting is stored once. */
  externalId: string;
  title: string;
  /** The public page of the posting, https only. */
  url: string | null;
  location: string | null;
  /** True or false when the board says; null when it does not. */
  remote: boolean | null;
  team: string | null;
  /** Plain text. */
  description: string | null;
  publishedAt: Date | null;
}

/** The same limits as a job's fields (jobs.schemas.ts), so a posting always fits a job. */
export const POSTING_LIMITS = { title: 200, location: 200, team: 200, description: 20_000, url: 2_000 } as const;

/** Trimmed and cut to `max` characters; empty or missing becomes null. */
export function cleanText(value: string | null | undefined, max: number): string | null {
  const text = value?.trim().slice(0, max).trim();
  return text ? text : null;
}

/** The URL when it is a valid https one that fits a job's URL field; anything else becomes null. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.href.length <= POSTING_LIMITS.url ? url.href : null;
  } catch {
    return null;
  }
}

/** A date from an ISO string or epoch milliseconds; anything unreadable becomes null. */
export function safeDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A posting from its parts, every text cleaned and cut. Null without an id or a title. */
export function toBoardPosting(parts: {
  externalId: string | null | undefined;
  title: string | null | undefined;
  url?: string | null;
  location?: string | null;
  remote?: boolean | null;
  team?: string | null;
  description?: string | null;
  publishedAt?: string | number | null;
}): BoardPosting | null {
  const externalId = cleanText(parts.externalId, 500);
  const title = cleanText(parts.title, POSTING_LIMITS.title);
  if (!externalId || !title) {
    return null;
  }
  return {
    externalId,
    title,
    url: safeUrl(parts.url),
    location: cleanText(parts.location, POSTING_LIMITS.location),
    remote: parts.remote ?? null,
    team: cleanText(parts.team, POSTING_LIMITS.team),
    // Lines of spaces only (Lever sends them) are dropped, and at most one blank line is kept between paragraphs.
    description: cleanText(
      parts.description?.replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'),
      POSTING_LIMITS.description,
    ),
    publishedAt: safeDate(parts.publishedAt),
  };
}
