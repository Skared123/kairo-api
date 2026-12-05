import { z } from 'zod';
import type { Contact } from '../contacts/contact.entity.js';
import type { Interview } from '../interviews/interview.entity.js';
import { interviewSchema, toInterviewResponse } from '../interviews/interviews.schemas.js';
import { JOB_STATUSES } from '../jobs/job.enums.js';
import type { Job } from '../jobs/job.entity.js';
import type { LearningItem } from '../learning/learning-item.entity.js';
import { learningItemSchema, toLearningItemResponse } from '../learning/learning.schemas.js';
import { taskSchema } from '../tasks/tasks.schemas.js';

export const followUpSchema = z.object({
  job: z.object({ id: z.uuid(), company: z.string(), title: z.string(), status: z.enum(JOB_STATUSES) }),
  /** The day to follow up, YYYY-MM-DD. */
  on: z.iso.date(),
  note: z.string().nullable(),
});
export type FollowUpResponse = z.infer<typeof followUpSchema>;

export const contactFollowUpSchema = z.object({
  contact: z.object({ id: z.uuid(), name: z.string(), company: z.string().nullable() }),
  /** The day to write again, YYYY-MM-DD. */
  on: z.iso.date(),
  note: z.string().nullable(),
});
export type ContactFollowUpResponse = z.infer<typeof contactFollowUpSchema>;

export const focusSchema = learningItemSchema.pick({
  id: true,
  title: true,
  kind: true,
  url: true,
  status: true,
  skills: true,
});
export type FocusResponse = z.infer<typeof focusSchema>;

export const todayInterviewSchema = interviewSchema
  .pick({ id: true, startsAt: true, durationMinutes: true, kind: true, format: true, location: true, contacts: true })
  .extend({
    job: z.object({ id: z.uuid(), company: z.string(), title: z.string(), status: z.enum(JOB_STATUSES) }),
  });
export type TodayInterviewResponse = z.infer<typeof todayInterviewSchema>;

/** Everything Today shows, not filtered by day: the browser sorts it into sections with its own date (decision 035). */
export const todaySchema = z.object({
  /**
   * The interviews that started in the last 24 hours or start later, of jobs in an open stage, the soonest first
   * (decision 079). Their prep is their job's open tasks, in `tasks`.
   */
  interviews: z.array(todayInterviewSchema),
  /** Open tasks, and those done in the last 48 hours. */
  tasks: z.array(taskSchema),
  /** The follow-ups of jobs in an open stage, soonest first. */
  followUps: z.array(followUpSchema),
  /** The contacts to write to again, soonest first (decision 037). */
  contactFollowUps: z.array(contactFollowUpSchema),
  /** The study item marked as focus, or null (decision 042). */
  focus: focusSchema.nullable(),
  /** The Radar's new postings still on their boards, waiting in its inbox (decision 059). */
  radarNew: z.int(),
});
export type TodayResponse = z.infer<typeof todaySchema>;

/** `interview.job` and `interview.contactLinks`, with their contacts, must be loaded. */
export function toTodayInterviewResponse(interview: Interview): TodayInterviewResponse {
  const { id, startsAt, durationMinutes, kind, format, location, contacts } = toInterviewResponse(interview);
  const { job } = interview;
  return {
    id,
    startsAt,
    durationMinutes,
    kind,
    format,
    location,
    contacts,
    job: { id: job!.id, company: job!.company, title: job!.title, status: job!.status },
  };
}

/** `job.nextFollowUpOn` must be set. */
export function toFollowUpResponse(job: Job): FollowUpResponse {
  return {
    job: { id: job.id, company: job.company, title: job.title, status: job.status },
    on: job.nextFollowUpOn!,
    note: job.nextFollowUpNote,
  };
}

/** `contact.nextFollowUpOn` must be set. */
export function toContactFollowUpResponse(contact: Contact): ContactFollowUpResponse {
  return {
    contact: { id: contact.id, name: contact.name, company: contact.company },
    on: contact.nextFollowUpOn!,
    note: contact.nextFollowUpNote,
  };
}

/** `item.skillLinks` must be loaded with their skills. */
export function toFocusResponse(item: LearningItem): FocusResponse {
  const { id, title, kind, url, status, skills } = toLearningItemResponse(item);
  return { id, title, kind, url, status, skills };
}
