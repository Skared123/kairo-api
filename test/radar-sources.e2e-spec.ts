import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { RadarSource } from '../src/radar/radar-source.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { FakeJobBoards } from './fake-job-boards.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

const EMPTY_GREENHOUSE = { jobs: [], meta: { total: 0 } };

/** Decision 058: the companies the Radar watches, added by their careers page. Fictional boards only. */
describe('Radar sources (e2e)', () => {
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

  const add = (user: SignedInUser, body: Record<string, unknown>) =>
    http.post('/radar/sources').set('Cookie', user.cookie).send(body);

  const list = async (user: SignedInUser) =>
    (await http.get('/radar/sources').set('Cookie', user.cookie).expect(200)).body as Record<string, unknown>[];

  it('adds a company from its careers page, after checking its board', async () => {
    boards.answer('greenhouse', 'acmerobotics', EMPTY_GREENHOUSE);
    const res = await add(ada, { url: 'https://job-boards.greenhouse.io/acmerobotics/jobs/4001' }).expect(201);

    expect(res.body).toEqual({
      id: expect.any(String),
      provider: 'greenhouse',
      board: 'acmerobotics',
      company: 'acmerobotics',
      careersUrl: 'https://job-boards.greenhouse.io/acmerobotics',
      lastCheckedAt: null,
      lastError: null,
      createdAt: expect.any(String),
    });
    expect(boards.requests).toEqual(['/greenhouse/v1/boards/acmerobotics/jobs?content=true']);
    expect(await list(ada)).toEqual([res.body]);
  });

  it("reads a Lever board in the EU region from Lever's EU host, apart from a US board of the same name", async () => {
    boards.answer('lever_eu', 'globex', []);
    const eu = await add(ada, { url: 'https://jobs.eu.lever.co/globex/a1b2c3' }).expect(201);
    expect(eu.body).toMatchObject({
      provider: 'lever_eu',
      board: 'globex',
      careersUrl: 'https://jobs.eu.lever.co/globex',
    });
    expect(boards.requests).toEqual(['/lever-eu/v0/postings/globex?mode=json']);

    // The same name on Lever's US host is another board, and another company.
    boards.answer('lever', 'globex', []);
    await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);
    expect((await list(ada)).map(({ provider }) => provider).sort()).toEqual(['lever', 'lever_eu']);
  });

  it('takes the name the user gives, and lists companies by name, ignoring case', async () => {
    boards.answer('lever', 'globex', []);
    boards.answer('ashby', 'Initech', { apiVersion: '1', jobs: [] });
    boards.answer('greenhouse', 'acmerobotics', EMPTY_GREENHOUSE);
    await add(ada, { url: 'https://jobs.ashbyhq.com/Initech', company: '' }).expect(201);
    await add(ada, { url: 'jobs.lever.co/globex', company: '  globex  ' }).expect(201);
    await add(ada, { url: 'boards.greenhouse.io/acmerobotics', company: 'Acme Robotics' }).expect(201);

    expect((await list(ada)).map(({ company, provider }) => [company, provider])).toEqual([
      ['Acme Robotics', 'greenhouse'],
      ['globex', 'lever'],
      ['Initech', 'ashby'],
    ]);
  });

  it('refuses other sites, LinkedIn included, without asking any board', async () => {
    for (const url of ['https://www.linkedin.com/jobs/view/123', 'https://acme.example/careers', 'jobs.lever.co/']) {
      const res = await add(ada, { url }).expect(400);
      expect(res.body.error).toBe('radar_url_unsupported');
    }
    await add(ada, {}).expect(400);
    await add(ada, { url: 'https://jobs.lever.co/globex', userId: grace.id }).expect(400);
    expect(boards.requests).toEqual([]);
    expect(await list(ada)).toEqual([]);
  });

  it('refuses a board that does not exist, or that cannot be read, and saves nothing', async () => {
    expect((await add(ada, { url: 'https://jobs.lever.co/nobody' }).expect(422)).body.error).toBe(
      'radar_board_not_found',
    );
    boards.answerRaw('lever', 'down', 503, 'Service Unavailable');
    expect((await add(ada, { url: 'https://jobs.lever.co/down' }).expect(502)).body.error).toBe(
      'radar_board_unreachable',
    );
    boards.answerRaw('ashby', 'broken', 200, 'not json');
    expect((await add(ada, { url: 'https://jobs.ashbyhq.com/broken' }).expect(502)).body.error).toBe(
      'radar_board_invalid',
    );
    expect(await list(ada)).toEqual([]);
  });

  it('refuses the same company twice, before asking its board again', async () => {
    boards.answer('lever', 'globex', []);
    await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);
    const again = await add(ada, { url: 'https://jobs.lever.co/globex/a1b2c3' }).expect(409);
    expect(again.body.error).toBe('radar_source_exists');
    expect(boards.requests).toHaveLength(1);
  });

  it('watches up to 100 companies', async () => {
    await dataSource.getRepository(RadarSource).insert(
      Array.from({ length: 100 }, (_, index) => ({
        userId: ada.id,
        provider: 'lever' as const,
        board: `company-${index}`,
        company: `Company ${index}`,
      })),
    );
    boards.answer('lever', 'globex', []);
    expect((await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(400)).body.error).toBe('radar_source_limit');
  });

  it('renames and removes a company', async () => {
    boards.answer('lever', 'globex', []);
    const { body: source } = await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);

    const renamed = await http
      .patch(`/radar/sources/${source.id}`)
      .set('Cookie', ada.cookie)
      .send({ company: 'Globex Corporation' })
      .expect(200);
    expect(renamed.body).toMatchObject({ id: source.id, company: 'Globex Corporation', board: 'globex' });
    await http.patch(`/radar/sources/${source.id}`).set('Cookie', ada.cookie).send({ company: ' ' }).expect(400);
    await http.patch(`/radar/sources/${source.id}`).set('Cookie', ada.cookie).send({ board: 'x' }).expect(400);

    await http.delete(`/radar/sources/${source.id}`).set('Cookie', ada.cookie).expect(204);
    expect(await list(ada)).toEqual([]);
    await http.delete(`/radar/sources/${source.id}`).set('Cookie', ada.cookie).expect(404);
  });

  it("deletes a user's companies with the user", async () => {
    boards.answer('lever', 'globex', []);
    await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(RadarSource).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never lists, renames or removes another user's company", async () => {
      boards.answer('lever', 'globex', []);
      const { body: source } = await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);

      expect(await list(grace)).toEqual([]);
      const renamed = await http
        .patch(`/radar/sources/${source.id}`)
        .set('Cookie', grace.cookie)
        .send({ company: 'Mine now' })
        .expect(404);
      expect(renamed.body.error).toBe('radar_source_not_found');
      await http.delete(`/radar/sources/${source.id}`).set('Cookie', grace.cookie).expect(404);
      expect(await list(ada)).toEqual([expect.objectContaining({ id: source.id, company: 'globex' })]);

      // The same company is Grace's to add too: each user has their own list.
      await add(grace, { url: 'https://jobs.lever.co/globex' }).expect(201);
      expect(await list(ada)).toHaveLength(1);
    });

    it("keeps the admin out of other users' companies too", async () => {
      boards.answer('lever', 'globex', []);
      const { body: source } = await add(ada, { url: 'https://jobs.lever.co/globex' }).expect(201);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      expect(await list(grace)).toEqual([]);
      await http.delete(`/radar/sources/${source.id}`).set('Cookie', grace.cookie).expect(404);
    });

    it('needs a session', async () => {
      await http.get('/radar/sources').expect(401);
      await http.post('/radar/sources').send({ url: 'https://jobs.lever.co/globex' }).expect(401);
    });
  });
});
