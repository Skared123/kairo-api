import { z } from 'zod';
import { text } from '../jobs/jobs.schemas.js';
import { INTERVIEW_FORMATS, INTERVIEW_KINDS } from './interview.enums.js';
import type { Interview } from './interview.entity.js';

/** The fields a user writes (docs/design/v0.12-interviews.md). */
const interviewFields = {
  /** The moment it starts, with its offset, as the browser reads it from its own clock. */
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.int().min(15).max(480).nullable().optional(),
  kind: z.enum(INTERVIEW_KINDS),
  format: z.enum(INTERVIEW_FORMATS),
  location: text(500),
  notes: text(4_000),
  debrief: text(4_000),
  /** Contacts linked to the job (decision 081). On an update it replaces the list. */
  contactIds: z.array(z.uuid()).max(20).optional(),
};

export const createInterviewSchema = z.strictObject({
  ...interviewFields,
  /** Moves a job in To review, To apply or Applied to Interviewing, in the same step (decision 080). */
  moveToInterviewing: z.boolean().optional(),
});
export type CreateInterviewDto = z.infer<typeof createInterviewSchema>;

export const updateInterviewSchema = z
  .strictObject(interviewFields)
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'send at least one field' });
export type UpdateInterviewDto = z.infer<typeof updateInterviewSchema>;

export const interviewSchema = z.object({
  id: z.uuid(),
  jobId: z.uuid(),
  startsAt: z.iso.datetime(),
  durationMinutes: z.int().nullable(),
  kind: z.enum(INTERVIEW_KINDS),
  format: z.enum(INTERVIEW_FORMATS),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  debrief: z.string().nullable(),
  /** Who it is with, by name. */
  contacts: z.array(z.object({ id: z.uuid(), name: z.string() })),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type InterviewResponse = z.infer<typeof interviewSchema>;

/** The response never carries the owner. `interview.contactLinks` must be loaded with their contacts. */
export function toInterviewResponse(interview: Interview): InterviewResponse {
  const contacts = (interview.contactLinks ?? [])
    .flatMap(({ contact }) => (contact ? [{ id: contact.id, name: contact.name }] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: interview.id,
    jobId: interview.jobId,
    startsAt: interview.startsAt.toISOString(),
    durationMinutes: interview.durationMinutes,
    kind: interview.kind,
    format: interview.format,
    location: interview.location,
    notes: interview.notes,
    debrief: interview.debrief,
    contacts,
    createdAt: interview.createdAt.toISOString(),
    updatedAt: interview.updatedAt.toISOString(),
  };
}
