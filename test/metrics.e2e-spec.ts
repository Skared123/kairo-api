import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import type { JobStatus } from '../src/jobs/job.enums.js';
import { JobStageChange } from '../src/jobs/job-stage-change.entity.js';
import { Job } from '../src/jobs/job.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

const DAY = 24 * 60 * 60 * 1000;
const MEXICO_CITY = 'America/Mexico_City';

const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

interface Metrics {
  period: { weeks: number; timeZone: string; from: string; to: string };
  weekly: { weekStart: string; applications: number }[];
  totals: {
    applications: number;
    responses: number;
    responseRate: number | null;
    interviews: number;
    offers: number;
    medianDaysToRespond: number | null;
  };
  bySource: { source: string | null; applications: number; responses: number; interviews: number; offers: number }[];
  byContact: Record<
    'withContact' | 'withoutContact',
    { applications: number; responses: number; responseRate: number | null }
  >;
}

/** Decision 063 to 065, on histories with known dates. Fictional jobs only. */
describe('Metrics (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let http: ReturnType<typeof request>;
  let ada: SignedInUser;
  let grace: SignedInUser;

  beforeEach(async () => {
    ({ app, dataSource } = await createTestApp());
    http = request(app.getHttpServer());
    ({ ada, grace } = await createTwoUsers(app));
  });

  afterEach(async () => {
    await app.close();
  });

  /**
   * A job of the user's with this history: each step a stage and when the job moved to it. The history is written
   * straight to the database, as only the database can date it in the past.
   */
  async function job(user: SignedInUser, steps: [JobStatus, Date][], fields: Record<string, unknown> = {}) {
    const { body } = await http
      .post('/jobs')
      .set('Cookie', user.cookie)
      .send({ company: 'Globex', title: `Engineer ${crypto.randomUUID()}`, ...fields })
      .expect(201);
    const changes = dataSource.getRepository(JobStageChange);
    await changes.delete({ jobId: body.id });
    await changes.insert(
      steps.map(([toStatus, changedAt], index) => ({
        jobId: body.id,
        fromStatus: index === 0 ? null : steps[index - 1][0],
        toStatus,
        changedAt,
      })),
    );
    await dataSource.getRepository(Job).update({ id: body.id }, { status: steps.at(-1)![0] });
    return body.id as string;
  }

  const metrics = async (user: SignedInUser, query = `timeZone=${MEXICO_CITY}`) =>
    (await http.get(`/metrics?${query}`).set('Cookie', user.cookie).expect(200)).body as Metrics;

  it('answers an empty period with zeros, and no rates', async () => {
    const result = await metrics(ada);
    expect(result.period).toEqual({
      weeks: 12,
      timeZone: MEXICO_CITY,
      from: expect.any(String),
      to: expect.any(String),
    });
    expect(result.weekly).toHaveLength(12);
    expect(result.weekly.every(({ applications }) => applications === 0)).toBe(true);
    expect(result.totals).toEqual({
      applications: 0,
      responses: 0,
      responseRate: null,
      interviews: 0,
      offers: 0,
      medianDaysToRespond: null,
    });
    expect(result.bySource).toEqual([]);
    expect(result.byContact).toEqual({
      withContact: { applications: 0, responses: 0, responseRate: null },
      withoutContact: { applications: 0, responses: 0, responseRate: null },
    });
  });

  it('counts applications, responses, interviews and offers from the history', async () => {
    // Applied, then an interview four days later.
    await job(ada, [
      ['to_review', daysAgo(10)],
      ['applied', daysAgo(9)],
      ['interviewing', daysAgo(5)],
    ]);
    // Saved straight as interviewing: an application and a response on the same day.
    await job(ada, [['interviewing', daysAgo(8)]]);
    // Rejected without ever applying: not an application.
    await job(ada, [
      ['to_review', daysAgo(10)],
      ['rejected', daysAgo(9)],
    ]);
    // A "no" four days after applying is a response, without an interview.
    await job(ada, [
      ['applied', daysAgo(7)],
      ['rejected', daysAgo(3)],
    ]);
    // Applied, then dropped by the user: an application without a response.
    await job(ada, [
      ['applied', daysAgo(6)],
      ['discarded', daysAgo(2)],
    ]);
    // An interview two days after applying, and then an offer.
    await job(ada, [
      ['applied', daysAgo(6)],
      ['interviewing', daysAgo(4)],
      ['offer', daysAgo(1)],
    ]);

    expect((await metrics(ada)).totals).toEqual({
      applications: 5,
      responses: 4,
      responseRate: 0.8,
      interviews: 3,
      offers: 1,
      // 0, 2, 4 and 4 days.
      medianDaysToRespond: 3,
    });
  });

  it('counts only what happened from the application on as its response', async () => {
    // Rejected first (by mistake, or an earlier round), applied later: no answer to this application yet.
    await job(ada, [
      ['rejected', daysAgo(20)],
      ['applied', daysAgo(5)],
    ]);
    expect((await metrics(ada)).totals).toMatchObject({ applications: 1, responses: 0, medianDaysToRespond: null });
  });

  it('counts a response that came after the period started, but not an application made before it', async () => {
    await job(ada, [
      ['applied', daysAgo(30)],
      ['interviewing', daysAgo(1)],
    ]);
    await job(ada, [
      ['applied', daysAgo(100)],
      ['interviewing', daysAgo(1)],
    ]);
    expect((await metrics(ada)).totals).toMatchObject({ applications: 1, responses: 1, medianDaysToRespond: 29 });
  });

  it('covers the last 4, 12 or 26 weeks, the current one included', async () => {
    await job(ada, [['applied', daysAgo(1)]]);
    await job(ada, [['applied', daysAgo(35)]]);
    await job(ada, [['applied', daysAgo(100)]]);

    for (const [weeks, applications] of [
      [4, 1],
      [12, 2],
      [26, 3],
    ]) {
      const result = await metrics(ada, `weeks=${weeks}&timeZone=${MEXICO_CITY}`);
      expect(result.period.weeks).toBe(weeks);
      expect(result.weekly).toHaveLength(weeks);
      expect(result.totals.applications).toBe(applications);
      expect(result.weekly.reduce((total, week) => total + week.applications, 0)).toBe(applications);
    }
  });

  it('lists every week from Monday to Monday, the first on the first day of the period', async () => {
    await job(ada, [['applied', daysAgo(0)]]);
    await job(ada, [['applied', daysAgo(14)]]);
    await job(ada, [['applied', daysAgo(14)]]);
    const { period, weekly } = await metrics(ada, `weeks=4&timeZone=${MEXICO_CITY}`);

    expect(weekly[0].weekStart).toBe(period.from);
    for (const [index, { weekStart }] of weekly.entries()) {
      const date = new Date(`${weekStart}T00:00:00Z`);
      expect(date.getUTCDay()).toBe(1);
      if (index > 0) {
        expect(date.getTime() - new Date(`${weekly[index - 1].weekStart}T00:00:00Z`).getTime()).toBe(7 * DAY);
      }
    }
    expect(weekly.at(-1)!.applications).toBeGreaterThanOrEqual(1);
    expect(weekly.reduce((total, week) => total + week.applications, 0)).toBe(3);
    expect(period.to >= weekly.at(-1)!.weekStart).toBe(true);
  });

  it("puts an application in the week of the user's time zone", async () => {
    // Half an hour before this week's Monday in Mexico City (UTC-6, no daylight saving): Sunday night there, already
    // Monday in UTC.
    const mexicoNow = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const sinceMonday = (mexicoNow.getUTCDay() + 6) % 7;
    const mondayInMexico = Date.UTC(
      mexicoNow.getUTCFullYear(),
      mexicoNow.getUTCMonth(),
      mexicoNow.getUTCDate() - sinceMonday,
    );
    const sundayNight = new Date(mondayInMexico + 6 * 60 * 60 * 1000 - 30 * 60 * 1000);
    await job(ada, [['applied', sundayNight]]);

    const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);
    const weekIn = async (timeZone: string) =>
      (await metrics(ada, `weeks=4&timeZone=${timeZone}`)).weekly.find(({ applications }) => applications === 1)
        ?.weekStart;

    expect(await weekIn(MEXICO_CITY)).toBe(isoDate(mondayInMexico - 7 * DAY));
    expect(await weekIn('UTC')).toBe(isoDate(mondayInMexico));
  });

  it('compares sources, most applications first, the Radar and no source included', async () => {
    await job(
      ada,
      [
        ['applied', daysAgo(5)],
        ['interviewing', daysAgo(2)],
      ],
      { source: 'radar' },
    );
    await job(ada, [['applied', daysAgo(5)]], { source: 'radar' });
    await job(
      ada,
      [
        ['applied', daysAgo(5)],
        ['offer', daysAgo(1)],
      ],
      { source: 'referral' },
    );
    await job(ada, [['applied', daysAgo(5)]]);

    expect((await metrics(ada)).bySource).toEqual([
      { source: 'radar', applications: 2, responses: 1, responseRate: 0.5, interviews: 1, offers: 0 },
      { source: 'referral', applications: 1, responses: 1, responseRate: 1, interviews: 1, offers: 1 },
      { source: null, applications: 1, responses: 0, responseRate: 0, interviews: 0, offers: 0 },
    ]);
  });

  it('compares applications with and without a contact', async () => {
    const withContact = await job(ada, [
      ['applied', daysAgo(5)],
      ['interviewing', daysAgo(2)],
    ]);
    await job(ada, [['applied', daysAgo(5)]]);
    await job(ada, [
      ['applied', daysAgo(5)],
      ['rejected', daysAgo(2)],
    ]);
    await job(ada, [['applied', daysAgo(5)]]);
    await http
      .post('/contacts')
      .set('Cookie', ada.cookie)
      .send({ name: 'Mariana Ortiz', jobIds: [withContact] })
      .expect(201);

    expect((await metrics(ada)).byContact).toEqual({
      withContact: { applications: 1, responses: 1, responseRate: 1 },
      withoutContact: { applications: 3, responses: 1, responseRate: 1 / 3 },
    });
  });

  it('refuses a period other than 4, 12 or 26 weeks, and a missing or unknown time zone', async () => {
    const get = (query: string) => http.get(`/metrics?${query}`).set('Cookie', ada.cookie);
    await get(`weeks=12&timeZone=${MEXICO_CITY}`).expect(200);
    await get(`weeks=5&timeZone=${MEXICO_CITY}`).expect(400);
    await get('weeks=12').expect(400);
    await get('timeZone=Mars/Phobos').expect(400);
    await get("timeZone=UTC';DROP TABLE jobs;--").expect(400);
    await get(`timeZone=${MEXICO_CITY}&userId=${grace.id}`).expect(400);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never counts another user's jobs", async () => {
      await job(
        grace,
        [
          ['applied', daysAgo(3)],
          ['interviewing', daysAgo(1)],
        ],
        { source: 'referral' },
      );
      expect((await metrics(ada)).totals.applications).toBe(0);
      expect((await metrics(grace)).totals.applications).toBe(1);
    });

    it("keeps the admin out of other users' metrics too", async () => {
      await job(ada, [['applied', daysAgo(3)]]);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });
      expect((await metrics(grace)).totals.applications).toBe(0);
    });

    it('needs a session', async () => {
      await http.get(`/metrics?timeZone=${MEXICO_CITY}`).expect(401);
    });
  });
});
