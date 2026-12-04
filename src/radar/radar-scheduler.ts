import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import { RadarCheckService } from './radar-check.service.js';

/** The first look, after the API starts: long enough for it to settle. */
export const FIRST_LOOK_MS = 60_000;

/** How often the scheduler looks for users due a check. */
export const LOOK_EVERY_MS = 60 * 60_000;

/** A user is due a check when their last one is older than this (decision 061). */
export const CHECK_EVERY = '24 hours';

/**
 * The Radar's daily check, at the first chance (decision 061): one minute after the API starts and then every hour, it
 * checks every active user who watches at least one company and whose last check is older than 24 hours. Kairo runs on
 * a laptop that is not always on, so a fixed hour would skip the days it is off at that hour.
 *
 * Registered through SchedulerRegistry, and only when RADAR_AUTO_CHECK is on: the end-to-end tests turn it off and call
 * `checkDueUsers()` themselves.
 */
@Injectable()
export class RadarScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(RadarScheduler.name);
  private running = false;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly registry: SchedulerRegistry,
    private readonly dataSource: DataSource,
    private readonly checks: RadarCheckService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('RADAR_AUTO_CHECK', { infer: true })) {
      return;
    }
    this.registry.addTimeout(
      'radar-first-look',
      setTimeout(() => void this.checkDueUsers(), FIRST_LOOK_MS),
    );
    this.registry.addInterval(
      'radar-hourly-look',
      setInterval(() => void this.checkDueUsers(), LOOK_EVERY_MS),
    );
  }

  /**
   * Checks every user due a check, one after another, and answers how many were checked. A look that starts while the
   * previous one still runs does nothing; a user whose check is already running (a manual one) is skipped. Errors are
   * logged, never thrown: the next look tries again.
   */
  async checkDueUsers(): Promise<number> {
    if (this.running) {
      return 0;
    }
    this.running = true;
    let checked = 0;
    try {
      for (const userId of await this.dueUsers()) {
        try {
          if (await this.checks.check(userId)) {
            checked++;
          }
        } catch (error) {
          this.logger.error(`Radar check failed for user ${userId}`, error instanceof Error ? error.stack : error);
        }
      }
    } catch (error) {
      this.logger.error('Radar could not look for users to check', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return checked;
  }

  /**
   * Active users with at least one company, never checked or last checked more than 24 hours ago: the never checked
   * first, then the longest waiting.
   */
  private async dueUsers(): Promise<string[]> {
    const rows = (await this.dataSource.query(
      `SELECT source.user_id AS "userId"
         FROM radar_sources source
         JOIN users ON users.id = source.user_id AND users.deactivated_at IS NULL
         LEFT JOIN radar_settings settings ON settings.user_id = source.user_id
        WHERE settings.last_run_at IS NULL OR settings.last_run_at < now() - $1::interval
        GROUP BY source.user_id, settings.last_run_at
        ORDER BY settings.last_run_at ASC NULLS FIRST, source.user_id`,
      [CHECK_EVERY],
    )) as { userId: string }[];
    return rows.map(({ userId }) => userId);
  }
}
