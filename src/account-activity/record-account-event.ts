import type { EntityManager } from 'typeorm';
import { AccountEvent, type AccountEventType } from './account-event.entity.js';

/**
 * Records a reset or a change of the user's password (decision 055). Callers pass the manager of the transaction
 * that changes the password, so the event and the change are saved together or not at all.
 */
export async function recordAccountEvent(
  manager: EntityManager,
  userId: string,
  type: AccountEventType,
): Promise<void> {
  await manager.insert(AccountEvent, { userId, type });
}
