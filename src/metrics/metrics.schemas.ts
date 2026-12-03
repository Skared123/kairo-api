import { z } from 'zod';
import { JOB_SOURCES, type JobStatus } from '../jobs/job.enums.js';

/** The periods Metrics offers, in weeks (decision 065). */
export const METRICS_PERIODS = [4, 12, 26] as const;

/** Stages that make a job an application: it was applied to (decision 063). */
export const APPLIED_STATUSES = ['applied', 'interviewing', 'offer', 'accepted'] as const satisfies JobStatus[];

/** Stages that, after applying, mean the company answered: a "no" is an answer too (decision 063). */
export const RESPONSE_STATUSES = ['interviewing', 'offer', 'accepted', 'rejected'] as const satisfies JobStatus[];

export const INTERVIEW_STATUSES = ['interviewing', 'offer', 'accepted'] as const satisfies JobStatus[];
export const OFFER_STATUSES = ['offer', 'accepted'] as const satisfies JobStatus[];

/** Whether the runtime knows this IANA time zone; PostgreSQL reads the same database of them. */
function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const metricsQuerySchema = z.strictObject({
  weeks: z
    .enum(METRICS_PERIODS.map(String) as [string, ...string[]])
    .default('12')
    .transform(Number),
  /** The browser's time zone, in which weeks run Monday to Sunday (decision 064). */
  timeZone: z
    .string()
    .max(64)
    .regex(/^[A-Za-z0-9_+\-/]+$/)
    .refine(isTimeZone, 'must be an IANA time zone such as America/Mexico_City'),
});
export type MetricsQuery = z.infer<typeof metricsQuerySchema>;

const rate = z.number().min(0).max(1).nullable();

const outcomeCounts = {
  applications: z.int(),
  responses: z.int(),
  responseRate: rate,
};

export const metricsSchema = z.object({
  period: z.object({
    weeks: z.int(),
    timeZone: z.string(),
    /** The first day of the period and today, in the time zone. */
    from: z.iso.date(),
    to: z.iso.date(),
  }),
  /** Every week of the period, oldest first, empty ones included. */
  weekly: z.array(z.object({ weekStart: z.iso.date(), applications: z.int() })),
  totals: z.object({
    ...outcomeCounts,
    interviews: z.int(),
    offers: z.int(),
    /** Null without responses. */
    medianDaysToRespond: z.number().nullable(),
  }),
  /** Most applications first; `source` is null for jobs without one. */
  bySource: z.array(
    z.object({
      source: z.enum(JOB_SOURCES).nullable(),
      ...outcomeCounts,
      interviews: z.int(),
      offers: z.int(),
    }),
  ),
  /** A job "with a contact" has one linked to it now (decision 036). */
  byContact: z.object({
    withContact: z.object(outcomeCounts),
    withoutContact: z.object(outcomeCounts),
  }),
});
export type MetricsResponse = z.infer<typeof metricsSchema>;
