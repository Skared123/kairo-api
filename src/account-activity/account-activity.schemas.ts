import { z } from 'zod';
import { ACCOUNT_EVENT_TYPES, type AccountEvent } from './account-event.entity.js';

/** The most events GET /account/activity returns, newest first. */
export const MAX_ACCOUNT_EVENTS = 50;

export const accountEventSchema = z.object({
  id: z.uuid(),
  type: z.enum(ACCOUNT_EVENT_TYPES),
  occurredAt: z.iso.datetime(),
  /** When the user dismissed the notice of a reset. Null until then, and always null for a change. */
  seenAt: z.iso.datetime().nullable(),
});
export type AccountEventResponse = z.infer<typeof accountEventSchema>;

export const accountActivitySchema = z.array(accountEventSchema);

/** The response never carries the owner: the events a user sees are theirs. */
export function toAccountEventResponse({ id, type, occurredAt, seenAt }: AccountEvent): AccountEventResponse {
  return { id, type, occurredAt: occurredAt.toISOString(), seenAt: seenAt?.toISOString() ?? null };
}
