import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.schema.js';
import type { BoardPosting, BoardProvider } from './board-posting.js';
import { parseBoard } from './parse-board.js';

/** Why a board could not be read; saved on the company as its last error (docs/design/v0.8-radar.md). */
export const BOARD_ERRORS = ['board_not_found', 'board_unreachable', 'board_invalid'] as const;
export type BoardErrorReason = (typeof BOARD_ERRORS)[number];

export class BoardError extends Error {
  constructor(readonly reason: BoardErrorReason) {
    super(reason);
  }
}

/** How long one board may take to answer. */
export const BOARD_TIMEOUT_MS = 15_000;

/** The largest answer read: far above a big company's board with every description, small enough to parse. */
export const MAX_BOARD_BYTES = 20_000_000;

/** The public APIs, unless the environment points elsewhere (the tests' fake boards, decision 062). */
const DEFAULT_BASE_URLS: Record<BoardProvider, string> = {
  greenhouse: 'https://boards-api.greenhouse.io',
  lever: 'https://api.lever.co',
  lever_eu: 'https://api.eu.lever.co',
  ashby: 'https://api.ashbyhq.com',
};

/**
 * Reads a company's published postings from its public job board (decision 058). No key is needed, nothing about the
 * user is sent, and every answer is parsed as untrusted input. All three providers answer 404 for a board that does
 * not exist (checked by hand, as their docs do not say). Lever's EU region serves the same API from its own host.
 */
@Injectable()
export class JobBoards {
  private readonly baseUrls: Record<BoardProvider, string>;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrls = {
      greenhouse: config.get('RADAR_GREENHOUSE_URL', { infer: true }) ?? DEFAULT_BASE_URLS.greenhouse,
      lever: config.get('RADAR_LEVER_URL', { infer: true }) ?? DEFAULT_BASE_URLS.lever,
      lever_eu: config.get('RADAR_LEVER_EU_URL', { infer: true }) ?? DEFAULT_BASE_URLS.lever_eu,
      ashby: config.get('RADAR_ASHBY_URL', { infer: true }) ?? DEFAULT_BASE_URLS.ashby,
    };
  }

  /** The URL of the board's list of postings. */
  endpoint(provider: BoardProvider, board: string): string {
    const name = encodeURIComponent(board);
    const base = this.baseUrls[provider].replace(/\/+$/, '');
    switch (provider) {
      case 'greenhouse':
        return `${base}/v1/boards/${name}/jobs?content=true`;
      case 'lever':
      case 'lever_eu':
        return `${base}/v0/postings/${name}?mode=json`;
      case 'ashby':
        return `${base}/posting-api/job-board/${name}`;
    }
  }

  /** The board's published postings. Throws a BoardError when the board is missing, down, slow or answers nonsense. */
  async fetch(provider: BoardProvider, board: string): Promise<BoardPosting[]> {
    let response: Response;
    let body: string;
    try {
      response = await fetch(this.endpoint(provider, board), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(BOARD_TIMEOUT_MS),
      });
      if (response.status === 404) {
        throw new BoardError('board_not_found');
      }
      if (!response.ok) {
        throw new BoardError('board_unreachable');
      }
      body = await response.text();
    } catch (error) {
      throw error instanceof BoardError ? error : new BoardError('board_unreachable');
    }

    if (body.length > MAX_BOARD_BYTES) {
      throw new BoardError('board_invalid');
    }
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      throw new BoardError('board_invalid');
    }
    const postings = parseBoard(provider, json);
    if (!postings) {
      throw new BoardError('board_invalid');
    }
    return postings;
  }
}
