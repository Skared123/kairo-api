import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { MAX_ACCOUNT_EVENTS } from './account-activity.schemas.js';
import { AccountEvent } from './account-event.entity.js';

/**
 * The current user's account activity (decision 055). Always read by the user's own id, never by one from the URL.
 * Events are written by `recordAccountEvent`, and nothing here edits or deletes them: dismissing a notice only sets
 * `seenAt`.
 */
@Injectable()
export class AccountActivityService {
  constructor(@InjectRepository(AccountEvent) private readonly events: Repository<AccountEvent>) {}

  /** The user's events, newest first. */
  list(userId: string): Promise<AccountEvent[]> {
    return this.events.find({
      where: { userId },
      order: { occurredAt: 'DESC', id: 'DESC' },
      take: MAX_ACCOUNT_EVENTS,
    });
  }

  /** Dismisses the notice of every reset the user has not seen yet. */
  async markResetsSeen(userId: string): Promise<void> {
    await this.events.update({ userId, type: 'password_reset', seenAt: IsNull() }, { seenAt: new Date() });
  }
}
