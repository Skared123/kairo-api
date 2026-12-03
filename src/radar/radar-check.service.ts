import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import type { BoardPosting } from './boards/board-posting.js';
import { BoardError, JobBoards } from './boards/job-boards.js';
import { passesFilter, type RadarFilter } from './radar-filter.js';
import { RadarPosting } from './radar-posting.entity.js';
import { RadarSettings } from './radar-settings.entity.js';
import { RadarSource } from './radar-source.entity.js';
import { toSettingsResponse } from './radar.schemas.js';

/** What one check did. */
export interface CheckSummary {
  /** Companies whose board was asked. */
  checked: number;
  /** Postings that passed the filter and were not in the inbox before. */
  newPostings: number;
  /** Companies whose board could not be read; each keeps its error. */
  failed: number;
}

/** Rows per insert: well under PostgreSQL's limit of parameters per query. */
const INSERT_CHUNK = 500;

/**
 * Checks a user's companies (docs/design/v0.8-radar.md, "The check"). One company at a time; one that fails keeps its
 * error and the check goes on. Only postings that pass the filter are stored, each once per board, so a dismissed one
 * never comes back; postings no longer on the board are marked closed, and reopened if they come back.
 */
@Injectable()
export class RadarCheckService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly boards: JobBoards,
    @InjectRepository(RadarSource) private readonly sources: Repository<RadarSource>,
    @InjectRepository(RadarSettings) private readonly settings: Repository<RadarSettings>,
    @InjectRepository(RadarPosting) private readonly postings: Repository<RadarPosting>,
  ) {}

  /**
   * Checks the user's companies, or answers null when a check of theirs is already running: a per-user advisory lock,
   * held on its own connection for the whole check, keeps a manual check and the schedule from overlapping.
   */
  async check(userId: string): Promise<CheckSummary | null> {
    const key = `kairo.radar.check:${userId}`;
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      const [{ locked }] = (await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [key])) as {
        locked: boolean;
      }[];
      if (!locked) {
        return null;
      }
      try {
        return await this.run(userId);
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
      }
    } finally {
      await runner.release();
    }
  }

  private async run(userId: string): Promise<CheckSummary> {
    const [sources, settings] = await Promise.all([
      this.sources.find({ where: { userId }, order: { createdAt: 'ASC' } }),
      this.settings.findOneBy({ userId }),
    ]);
    const filter = toSettingsResponse(settings);

    let newPostings = 0;
    let failed = 0;
    for (const source of sources) {
      const checkedAt = new Date();
      try {
        const postings = await this.boards.fetch(source.provider, source.board);
        newPostings += await this.store(source, postings, filter, checkedAt);
        await this.sources.update({ id: source.id, userId }, { lastCheckedAt: checkedAt, lastError: null });
      } catch (error) {
        if (!(error instanceof BoardError)) {
          throw error;
        }
        failed++;
        await this.sources.update({ id: source.id, userId }, { lastCheckedAt: checkedAt, lastError: error.reason });
      }
    }

    await this.settings.upsert({ userId, lastRunAt: new Date() }, ['userId']);
    return { checked: sources.length, newPostings, failed };
  }

  /** Stores the new postings that pass the filter and marks which ones left the board. Answers how many were new. */
  private async store(
    source: RadarSource,
    postings: BoardPosting[],
    filter: RadarFilter,
    checkedAt: Date,
  ): Promise<number> {
    // A board could list the same posting twice; it is stored once.
    const unique = [...new Map(postings.map((posting) => [posting.externalId, posting])).values()];
    const rows = unique
      .filter((posting) => passesFilter(posting, filter))
      .map((posting) => ({ ...posting, userId: source.userId, sourceId: source.id }));

    let inserted = 0;
    for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
      const result = await this.postings
        .createQueryBuilder()
        .insert()
        .into(RadarPosting)
        .values(rows.slice(start, start + INSERT_CHUNK))
        .orIgnore()
        .returning('id')
        .execute();
      inserted += (result.raw as unknown[]).length;
    }

    // Every published posting counts as still there, whether it passes the filter or not.
    const published = unique.map((posting) => posting.externalId);
    await this.postings
      .createQueryBuilder()
      .update()
      .set({ closedAt: checkedAt })
      .where('source_id = :sourceId AND closed_at IS NULL AND NOT (external_id = ANY(:published))', {
        sourceId: source.id,
        published,
      })
      .execute();
    await this.postings
      .createQueryBuilder()
      .update()
      .set({ closedAt: null })
      .where('source_id = :sourceId AND closed_at IS NOT NULL AND external_id = ANY(:published)', {
        sourceId: source.id,
        published,
      })
      .execute();
    return inserted;
  }
}
