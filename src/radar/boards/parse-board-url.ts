import type { BoardProvider } from './board-posting.js';

/** A company's board on a provider, as read from its careers page. */
export interface BoardRef {
  provider: BoardProvider;
  board: string;
}

/** The careers page hosts of each provider (docs/design/v0.8-radar.md); Lever's EU region is a provider of its own. */
const HOSTS: Record<string, BoardProvider> = {
  'boards.greenhouse.io': 'greenhouse',
  'job-boards.greenhouse.io': 'greenhouse',
  'jobs.lever.co': 'lever',
  'jobs.eu.lever.co': 'lever_eu',
  'jobs.ashbyhq.com': 'ashby',
};

/** Letters, digits, spaces, dots, dashes and underscores: what a board's name holds, and nothing that leaves a path. */
const BOARD_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,99}$/u;

/**
 * The provider and board of a careers page URL (decision 058): `boards.greenhouse.io/<board>`,
 * `job-boards.greenhouse.io/<board>` (and Greenhouse's embed form, `?for=<board>`), `jobs.lever.co/<board>`,
 * `jobs.eu.lever.co/<board>` and `jobs.ashbyhq.com/<board>`, with or without `https://`, and with anything after the board (a posting's page works
 * too). Null for any other site, LinkedIn included (CLAUDE.md, hard rules).
 */
export function parseBoardUrl(input: string): BoardRef | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }
  const provider = HOSTS[url.hostname.toLowerCase().replace(/^www\./, '')];
  if (!provider) {
    return null;
  }

  const segments = url.pathname.split('/').filter(Boolean);
  const raw = provider === 'greenhouse' && segments[0] === 'embed' ? url.searchParams.get('for') : segments[0];
  let board: string;
  try {
    board = decodeURIComponent(raw ?? '').trim();
  } catch {
    return null;
  }
  return BOARD_NAME.test(board) ? { provider, board } : null;
}
