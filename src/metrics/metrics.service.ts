import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { JobSource } from '../jobs/job.enums.js';
import {
  APPLIED_STATUSES,
  INTERVIEW_STATUSES,
  OFFER_STATUSES,
  RESPONSE_STATUSES,
  type MetricsQuery,
  type MetricsResponse,
} from './metrics.schemas.js';

/** One application made in the period, with what came of it. */
interface ApplicationRow {
  source: JobSource | null;
  /** Monday of its week, YYYY-MM-DD in the user's time zone. */
  weekStart: string;
  responded: boolean;
  interviewed: boolean;
  offered: boolean;
  hasContact: boolean;
  /** From the application to its first response; null without one. */
  daysToRespond: number | null;
}

/**
 * The user's metrics (docs/design/v0.9-metrics.md), computed on request from their jobs' stage history and never
 * stored. The SQL finds each application of the period and what came of it, in the user's time zone (decision 064);
 * the counting is done here. Every query filters by the user.
 */
@Injectable()
export class MetricsService {
  constructor(private readonly dataSource: DataSource) {}

  async metrics(userId: string, { weeks, timeZone }: MetricsQuery): Promise<MetricsResponse> {
    const [{ from, to }] = (await this.dataSource.query(
      `SELECT to_char(${PERIOD_START}, 'YYYY-MM-DD') AS "from", to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS "to"`,
      [timeZone, weeks],
    )) as { from: string; to: string }[];

    const rows = (await this.dataSource.query(APPLICATIONS_SQL, [
      timeZone,
      weeks,
      userId,
      APPLIED_STATUSES,
      RESPONSE_STATUSES,
      INTERVIEW_STATUSES,
      OFFER_STATUSES,
    ])) as (Omit<ApplicationRow, 'daysToRespond'> & { daysToRespond: string | null })[];
    const applications: ApplicationRow[] = rows.map((row) => ({
      ...row,
      daysToRespond: row.daysToRespond === null ? null : Number(row.daysToRespond),
    }));

    return {
      period: { weeks, timeZone, from, to },
      weekly: weekStarts(from, weeks).map((weekStart) => ({
        weekStart,
        applications: applications.filter((application) => application.weekStart === weekStart).length,
      })),
      totals: {
        ...outcomes(applications),
        interviews: applications.filter((application) => application.interviewed).length,
        offers: applications.filter((application) => application.offered).length,
        medianDaysToRespond: median(
          applications.flatMap(({ daysToRespond }) => (daysToRespond === null ? [] : [daysToRespond])),
        ),
      },
      bySource: bySource(applications),
      byContact: {
        withContact: outcomes(applications.filter((application) => application.hasContact)),
        withoutContact: outcomes(applications.filter((application) => !application.hasContact)),
      },
    };
  }
}

/**
 * Monday 00:00 of the period's first week, as a local timestamp in the time zone ($1), `$2` weeks back with this one.
 */
const PERIOD_START = `(date_trunc('week', now() AT TIME ZONE $1) - make_interval(weeks => $2::int - 1))`;

/**
 * Each of the user's applications made in the period (decision 063): its first change to an applied stage falls on
 * or after the period's start, in the user's time zone. What came of it is read from the changes from that moment on.
 * Parameters: $1 time zone, $2 weeks, $3 user, $4 to $7 the applied, response, interview and offer stages.
 */
const APPLICATIONS_SQL = `
  WITH applications AS (
    SELECT job.id, job.source, MIN(change.changed_at) AS applied_at
      FROM jobs job
      JOIN job_stage_changes change ON change.job_id = job.id
     WHERE job.user_id = $3 AND change.to_status::text = ANY($4)
     GROUP BY job.id, job.source
    HAVING MIN(change.changed_at) AT TIME ZONE $1 >= ${PERIOD_START}
  )
  SELECT application.source,
         to_char(date_trunc('week', application.applied_at AT TIME ZONE $1), 'YYYY-MM-DD') AS "weekStart",
         BOOL_OR(change.to_status::text = ANY($5)) AS responded,
         BOOL_OR(change.to_status::text = ANY($6)) AS interviewed,
         BOOL_OR(change.to_status::text = ANY($7)) AS offered,
         EXISTS (SELECT 1 FROM job_contacts link WHERE link.job_id = application.id) AS "hasContact",
         EXTRACT(EPOCH FROM MIN(change.changed_at) FILTER (WHERE change.to_status::text = ANY($5))
                            - application.applied_at) / 86400 AS "daysToRespond"
    FROM applications application
    JOIN job_stage_changes change ON change.job_id = application.id AND change.changed_at >= application.applied_at
   GROUP BY application.id, application.source, application.applied_at
`;

/** The Monday of every week of the period, oldest first. */
function weekStarts(from: string, weeks: number): string[] {
  const [year, month, day] = from.split('-').map(Number);
  return Array.from({ length: weeks }, (_, index) =>
    new Date(Date.UTC(year, month - 1, day + index * 7)).toISOString().slice(0, 10),
  );
}

function outcomes(applications: ApplicationRow[]) {
  const responses = applications.filter((application) => application.responded).length;
  return {
    applications: applications.length,
    responses,
    responseRate: applications.length === 0 ? null : responses / applications.length,
  };
}

function bySource(applications: ApplicationRow[]): MetricsResponse['bySource'] {
  const sources = [...new Set(applications.map((application) => application.source))];
  return sources
    .map((source) => {
      const ofSource = applications.filter((application) => application.source === source);
      return {
        source,
        ...outcomes(ofSource),
        interviews: ofSource.filter((application) => application.interviewed).length,
        offers: ofSource.filter((application) => application.offered).length,
      };
    })
    .sort(
      (a, b) =>
        b.applications - a.applications ||
        (a.source === null ? 1 : b.source === null ? -1 : a.source.localeCompare(b.source)),
    );
}

/** The middle value, or the mean of the two middle ones, to one decimal; null for none. */
function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 10) / 10;
}
