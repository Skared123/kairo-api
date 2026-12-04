import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import type { BoardProvider } from '../src/radar/boards/board-posting.js';
import { RadarPosting } from '../src/radar/radar-posting.entity.js';
import { RadarSettings } from '../src/radar/radar-settings.entity.js';
import { RadarSource } from '../src/radar/radar-source.entity.js';
import { createTestApp } from './create-test-app.js';
import { FakeJobBoards } from './fake-job-boards.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

/** A Greenhouse board answer with these postings: `[id, title, location]`. Fictional companies only. */
const greenhouse = (...jobs: [number, string, string?][]) => ({
  jobs: jobs.map(([id, title, location]) => ({
    id,
    title,
    absolute_url: `https://job-boards.greenhouse.io/acmerobotics/jobs/${id}`,
    location: { name: location ?? 'Guadalajara' },
  })),
  meta: { total: jobs.length },
});

/** A Lever board answer with these postings: `[id, title, workplaceType]`. */
const lever = (...jobs: [string, string, string?][]) =>
  jobs.map(([id, text, workplaceType]) => ({
    id,
    text,
    hostedUrl: `https://jobs.lever.co/globex/${id}`,
    workplaceType: workplaceType ?? 'unspecified',
  }));

interface Posting {
  id: string;
  title: string;
  source: { company: string };
  remote: boolean | null;
  closedAt: string | null;
}

/** Docs/design/v0.8-radar.md, "The check": decisions 059 to 061 against the fake boards (decision 062). */
describe('Radar check (e2e)', () => {
  const boards = new FakeJobBoards();
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let http: ReturnType<typeof request>;
  let ada: SignedInUser;
  let grace: SignedInUser;

  beforeAll(() => boards.start());
  afterAll(() => boards.stop());

  beforeEach(async () => {
    boards.reset();
    ({ app, dataSource } = await createTestApp());
    http = request(app.getHttpServer());
    ({ ada, grace } = await createTwoUsers(app));
  });

  afterEach(async () => {
    await app.close();
  });

  /** A company in the user's Radar, written straight to the database: adding one is tested in radar-sources. */
  async function watch(user: SignedInUser, provider: BoardProvider, board: string, company = board): Promise<string> {
    const { id } = await dataSource.getRepository(RadarSource).save({ userId: user.id, provider, board, company });
    return id;
  }

  const filter = (user: SignedInUser, body: Record<string, unknown>) =>
    http
      .put('/radar/settings')
      .set('Cookie', user.cookie)
      .send({ includeKeywords: [], excludeKeywords: [], remoteOnly: false, ...body })
      .expect(200);

  const check = async (user: SignedInUser) =>
    (await http.post('/radar/check').set('Cookie', user.cookie).expect(200)).body as Record<string, number>;

  const inbox = async (user: SignedInUser, status = 'new') =>
    (await http.get(`/radar/postings?status=${status}`).set('Cookie', user.cookie).expect(200)).body as Posting[];

  const titles = async (user: SignedInUser) => (await inbox(user)).map(({ title }) => title).sort();

  it('checks every company and keeps the postings that pass the filter', async () => {
    await watch(ada, 'greenhouse', 'acmerobotics', 'Acme Robotics');
    await watch(ada, 'lever', 'globex', 'Globex');
    await filter(ada, { includeKeywords: ['engineer'], excludeKeywords: ['manager'] });
    boards.answer(
      'greenhouse',
      'acmerobotics',
      greenhouse([1, 'Senior Software Engineer'], [2, 'Engineering Manager'], [3, 'Product Designer']),
    );
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer', 'remote'], ['b', 'Frontend Engineer', 'hybrid']));

    expect(await check(ada)).toEqual({ checked: 2, newPostings: 3, failed: 0 });
    const postings = await inbox(ada);
    expect(postings.map(({ title, source, remote }) => [title, source.company, remote]).sort()).toEqual([
      ['Backend Engineer', 'Globex', true],
      ['Frontend Engineer', 'Globex', false],
      ['Senior Software Engineer', 'Acme Robotics', null],
    ]);

    const sources = await dataSource.getRepository(RadarSource).findBy({ userId: ada.id });
    expect(sources.every((source) => source.lastCheckedAt && source.lastError === null)).toBe(true);
    expect(
      (await dataSource.getRepository(RadarSettings).findOneByOrFail({ userId: ada.id })).lastRunAt,
    ).toBeInstanceOf(Date);
  });

  it("checks a Lever board in the EU region on Lever's EU host", async () => {
    await watch(ada, 'lever_eu', 'globex', 'Globex EU');
    boards.answer('lever_eu', 'globex', lever(['a', 'Platform Engineer', 'remote']));
    // A US board of the same name answering would be read by mistake: it must not be asked.
    boards.answer('lever', 'globex', lever(['z', 'Wrong region']));

    expect(await check(ada)).toEqual({ checked: 1, newPostings: 1, failed: 0 });
    expect((await inbox(ada)).map(({ title, source, remote }) => [title, source.company, remote])).toEqual([
      ['Platform Engineer', 'Globex EU', true],
    ]);
    expect(boards.requests).toEqual(['/lever-eu/v0/postings/globex?mode=json']);
  });

  it('stores each posting once, never brings back a dismissed one, and adds only what is new', async () => {
    await watch(ada, 'lever', 'globex');
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer']));
    expect(await check(ada)).toMatchObject({ newPostings: 2 });

    const dataEngineer = (await inbox(ada)).find(({ title }) => title === 'Data Engineer')!;
    await http.post(`/radar/postings/${dataEngineer.id}/dismiss`).set('Cookie', ada.cookie).expect(204);

    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer'], ['c', 'SRE']));
    expect(await check(ada)).toMatchObject({ newPostings: 1 });
    expect(await titles(ada)).toEqual(['Backend Engineer', 'SRE']);
    expect(await dataSource.getRepository(RadarPosting).countBy({ userId: ada.id })).toBe(3);
  });

  it('marks a posting its board no longer lists, and reopens it when it comes back', async () => {
    await watch(ada, 'lever', 'globex');
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer']));
    await check(ada);

    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer']));
    await check(ada);
    const closed = Object.fromEntries((await inbox(ada)).map(({ title, closedAt }) => [title, closedAt]));
    expect(closed['Backend Engineer']).toBeNull();
    expect(closed['Data Engineer']).toEqual(expect.any(String));

    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer']));
    await check(ada);
    expect((await inbox(ada)).every(({ closedAt }) => closedAt === null)).toBe(true);
  });

  it('does not close a posting that is still published but no longer passes the filter', async () => {
    await watch(ada, 'lever', 'globex');
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer']));
    await check(ada);
    await filter(ada, { includeKeywords: ['designer'] });
    await check(ada);
    expect((await inbox(ada))[0]).toMatchObject({ title: 'Backend Engineer', closedAt: null });
  });

  it('applies a filter change from the next check on', async () => {
    await watch(ada, 'lever', 'globex');
    await filter(ada, { includeKeywords: ['backend'] });
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Frontend Engineer']));
    await check(ada);
    expect(await titles(ada)).toEqual(['Backend Engineer']);

    await filter(ada, { includeKeywords: ['backend', 'frontend'] });
    expect(await check(ada)).toMatchObject({ newPostings: 1 });
    expect(await titles(ada)).toEqual(['Backend Engineer', 'Frontend Engineer']);
  });

  it('with Remote only, keeps what the board says is remote, and a Greenhouse location that says so', async () => {
    await watch(ada, 'lever', 'globex');
    await watch(ada, 'greenhouse', 'acmerobotics');
    await filter(ada, { remoteOnly: true });
    boards.answer(
      'lever',
      'globex',
      lever(['a', 'Remote role', 'remote'], ['b', 'Hybrid role', 'hybrid'], ['c', 'Unknown']),
    );
    boards.answer(
      'greenhouse',
      'acmerobotics',
      greenhouse([1, 'Anywhere', 'Remote - Mexico'], [2, 'Office', 'Guadalajara']),
    );

    await check(ada);
    expect(await titles(ada)).toEqual(['Anywhere', 'Remote role']);
  });

  it('records a company that fails and goes on with the rest', async () => {
    const missing = await watch(ada, 'greenhouse', 'nobody');
    const down = await watch(ada, 'lever', 'down');
    await watch(ada, 'ashby', 'Initech');
    boards.answerRaw('lever', 'down', 503, 'Service Unavailable');
    boards.answer('ashby', 'Initech', { apiVersion: '1', jobs: [{ id: 'x', title: 'Fullstack Engineer' }] });

    expect(await check(ada)).toEqual({ checked: 3, newPostings: 1, failed: 2 });
    const errors = async () =>
      Object.fromEntries(
        (await dataSource.getRepository(RadarSource).findBy({ userId: ada.id })).map(({ id, lastError }) => [
          id,
          lastError,
        ]),
      );
    expect(await errors()).toMatchObject({ [missing]: 'board_not_found', [down]: 'board_unreachable' });

    // Back up: the error clears.
    boards.answer('lever', 'down', lever());
    await check(ada);
    expect((await errors())[down]).toBeNull();
  });

  it('runs with no companies too, and records the run', async () => {
    expect(await check(ada)).toEqual({ checked: 0, newPostings: 0, failed: 0 });
    const settings = await http.get('/radar/settings').set('Cookie', ada.cookie).expect(200);
    expect(settings.body.lastRunAt).toEqual(expect.any(String));
  });

  it("refuses a second check of the same user while one runs, but not another user's", async () => {
    await watch(ada, 'lever', 'slow');
    await watch(grace, 'lever', 'globex');
    boards.answer('lever', 'slow', lever(['a', 'Engineer']), { delayMs: 600 });
    boards.answer('lever', 'globex', lever());

    const first = http
      .post('/radar/check')
      .set('Cookie', ada.cookie)
      .then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const second = await http.post('/radar/check').set('Cookie', ada.cookie);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('radar_check_running');
    await http.post('/radar/check').set('Cookie', grace.cookie).expect(200);

    expect((await first).status).toBe(200);
    // Released: the next one runs.
    await check(ada);
  });

  it('counts the new postings still on their boards in Today', async () => {
    await watch(ada, 'lever', 'globex');
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer'], ['c', 'SRE']));
    await check(ada);
    const backend = (await inbox(ada)).find(({ title }) => title === 'Backend Engineer')!;
    await http.post(`/radar/postings/${backend.id}/dismiss`).set('Cookie', ada.cookie).expect(204);
    // SRE leaves the board: it stays in the inbox, closed, and no longer counts.
    boards.answer('lever', 'globex', lever(['a', 'Backend Engineer'], ['b', 'Data Engineer']));
    await check(ada);

    const today = async (user: SignedInUser) =>
      (await http.get('/today').set('Cookie', user.cookie).expect(200)).body.radarNew as number;
    expect(await titles(ada)).toEqual(['Data Engineer', 'SRE']);
    expect(await today(ada)).toBe(1);
    expect(await today(grace)).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("checks only the user's own companies, and fills only their own inbox", async () => {
      await watch(ada, 'lever', 'globex');
      const graces = await watch(grace, 'ashby', 'Initech');
      boards.answer('lever', 'globex', lever(['a', 'Backend Engineer']));

      await check(ada);
      expect(boards.requests).toEqual(['/lever/v0/postings/globex?mode=json']);
      expect(await inbox(grace)).toEqual([]);
      expect((await dataSource.getRepository(RadarSource).findOneByOrFail({ id: graces })).lastCheckedAt).toBeNull();
      expect(await dataSource.getRepository(RadarSettings).countBy({ userId: grace.id })).toBe(0);
    });

    it('needs a session', async () => {
      await http.post('/radar/check').expect(401);
      await http.get('/radar/postings').expect(401);
    });
  });
});
