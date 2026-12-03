import type { BoardPosting } from './boards/board-posting.js';
import { keywordKey } from './radar.schemas.js';

/** The filter of decision 060, as the check applies it. */
export interface RadarFilter {
  includeKeywords: string[];
  excludeKeywords: string[];
  remoteOnly: boolean;
}

/**
 * Whether a posting passes the user's filter (decision 060). Words match anywhere in the title, ignoring case and
 * accents. An excluded word wins over an included one. With **Remote only**, a posting must be one its board says is
 * remote: an unknown workplace does not pass.
 */
export function passesFilter(posting: Pick<BoardPosting, 'title' | 'remote'>, filter: RadarFilter): boolean {
  if (filter.remoteOnly && posting.remote !== true) {
    return false;
  }
  const title = keywordKey(posting.title);
  if (filter.excludeKeywords.some((word) => title.includes(keywordKey(word)))) {
    return false;
  }
  return filter.includeKeywords.length === 0 || filter.includeKeywords.some((word) => title.includes(keywordKey(word)));
}
