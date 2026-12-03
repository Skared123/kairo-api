import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { DataSource, Repository } from 'typeorm';
import { Job } from '../src/jobs/job.entity.js';
import { RadarPosting } from '../src/radar/radar-posting.entity.js';
import { RadarSource } from '../src/radar/radar-source.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

interface Posting {
  id: string;
  title: string;
  status: string;
  jobId: string | null;
  alreadyInJobs: boolean;
}

/** Decision 059: the Radar inbox, and adding a posting to the jobs. Fictional companies only. */
describe('Radar inbox (e2e)', () => {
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
   * A posting in the user's inbox, written straight to the database: finding them is tested in radar-check. The
   * company is Globex on Lever unless the user already has one.
   */
  async function found(user: SignedInUser, fields: Partial<RadarPosting> = {}): Promise<string> {
    const sources = dataSource.getRepository(RadarSource);
    const source =
      (await sources.findOneBy({ userId: user.id })) ??
      (await sources.save({ userId: user.id, provider: 'lever' as const, board: 'globex', company: 'Globex' }));
    const externalId = fields.externalId ?? crypto.randomUUID();
    const { id } = await dataSource.getRepository(RadarPosting).save({
      userId: user.id,
      sourceId: source.id,
      externalId,
      title: 'Backend Engineer',
      url: `https://jobs.lever.co/globex/${externalId}`,
      ...fields,
    });
    return id;
  }

  const inbox = async (user: SignedInUser, query = '') =>
    (await http.get(`/radar/postings${query}`).set('Cookie', user.cookie).expect(200)).body as Posting[];

  const add = (user: SignedInUser, id: string) => http.post(`/radar/postings/${id}/add`).set('Cookie', user.cookie);
  const dismiss = (user: SignedInUser, id: string) =>
    http.post(`/radar/postings/${id}/dismiss`).set('Cookie', user.cookie);

  it('lists the new postings, newest first, with their company', async () => {
    await found(ada, { title: 'Older', firstSeenAt: new Date('2026-11-30T10:00:00Z') });
    const newer = await found(ada, {
      title: 'Newer',
      location: 'Remote, LATAM',
      remote: true,
      team: 'Payments',
      publishedAt: new Date('2026-12-01T09:00:00Z'),
      firstSeenAt: new Date('2026-12-02T10:00:00Z'),
    });

    const postings = await inbox(ada);
    expect(postings.map(({ title }) => title)).toEqual(['Newer', 'Older']);
    expect(postings[0]).toEqual({
      id: newer,
      source: { id: expect.any(String), company: 'Globex', provider: 'lever' },
      title: 'Newer',
      url: expect.stringMatching(/^https:\/\/jobs\.lever\.co\/globex\//),
      location: 'Remote, LATAM',
      remote: true,
      team: 'Payments',
      publishedAt: '2026-12-01T09:00:00.000Z',
      firstSeenAt: '2026-12-02T10:00:00.000Z',
      closedAt: null,
      status: 'new',
      jobId: null,
      alreadyInJobs: false,
    });
    await http.get('/radar/postings?status=closed').set('Cookie', ada.cookie).expect(400);
  });

  it('says when one of the jobs already has the posting\'s URL', async () => {
    await found(ada, { externalId: 'a1', url: 'https://jobs.lever.co/globex/a1' });
    await found(ada, { externalId: 'b2', url: 'https://jobs.lever.co/globex/b2' });
    await found(ada, { externalId: 'c3', url: null });
    await http
      .post('/jobs')
      .set('Cookie', ada.cookie)
      .send({ company: 'Globex', title: 'Backend Engineer', url: 'https://jobs.lever.co/globex/a1' })
      .expect(201);
    // Grace's job with the other URL does not count for Ada.
    await http
      .post('/jobs')
      .set('Cookie', grace.cookie)
      .send({ company: 'Globex', title: 'Backend Engineer', url: 'https://jobs.lever.co/globex/b2' })
      .expect(201);

    const known = Object.fromEntries((await inbox(ada)).map(({ id, alreadyInJobs }) => [id, alreadyInJobs]));
    expect(Object.values(known).sort()).toEqual([false, false, true]);
  });

  it('adds a posting to the jobs "to review", from the Radar, with what the board said', async () => {
    const id = await found(ada, {
      title: 'Backend Engineer',
      url: 'https://jobs.lever.co/globex/a1',
      location: 'Remote, LATAM',
      remote: true,
      description: 'Globex moves money.',
    });

    const res = await add(ada, id).expect(201);
    expect(res.body).toMatchObject({
      company: 'Globex',
      title: 'Backend Engineer',
      url: 'https://jobs.lever.co/globex/a1',
      source: 'radar',
      workMode: 'remote',
      location: 'Remote, LATAM',
      description: 'Globex moves money.',
      status: 'to_review',
      possibleDuplicates: [],
    });
    const history = await http.get(`/jobs/${res.body.id}/history`).set('Cookie', ada.cookie).expect(200);
    expect(history.body).toHaveLength(1);

    expect(await inbox(ada)).toEqual([]);
    const [added] = await inbox(ada, '?status=added');
    expect(added).toMatchObject({ id, status: 'added', jobId: res.body.id, alreadyInJobs: true });

    const again = await add(ada, id).expect(409);
    expect(again.body.error).toBe('radar_posting_added');
    expect(await dataSource.getRepository(Job).countBy({ userId: ada.id })).toBe(1);
  });

  it('leaves the work mode empty when the board does not say remote, and warns about a possible duplicate', async () => {
    await http
      .post('/jobs')
      .set('Cookie', ada.cookie)
      .send({ company: 'Globex', title: 'Backend Engineer', url: 'https://globex.example/jobs/1' })
      .expect(201);
    const id = await found(ada, { title: 'Backend Engineer', remote: false });

    const res = await add(ada, id).expect(201);
    expect(res.body.workMode).toBeNull();
    expect(res.body.possibleDuplicates).toEqual([expect.objectContaining({ company: 'Globex' })]);
  });

  it('makes one job from two clicks at once', async () => {
    const id = await found(ada);
    // Both clicks read the posting as new before either claims it: only the claim can tell them apart.
    const postings = app.get<Repository<RadarPosting>>(getRepositoryToken(RadarPosting));
    const findOne = postings.findOne.bind(postings);
    let arrived = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(postings, 'findOne').mockImplementation(async (options) => {
      const posting = await findOne(options);
      if (++arrived === 2) {
        release();
      }
      await bothRead;
      return posting;
    });

    try {
      const [first, second] = await Promise.all([add(ada, id), add(ada, id)]);
      expect([first.status, second.status].sort()).toEqual([201, 409]);
    } finally {
      spy.mockRestore();
    }
    expect(await dataSource.getRepository(Job).countBy({ userId: ada.id })).toBe(1);
  });

  it('dismisses a posting for good, and can still add a dismissed one', async () => {
    const id = await found(ada);
    await dismiss(ada, id).expect(204);
    await dismiss(ada, id).expect(204);
    expect(await inbox(ada)).toEqual([]);
    expect((await inbox(ada, '?status=dismissed')).map((posting) => posting.id)).toEqual([id]);

    await add(ada, id).expect(201);
    const refused = await dismiss(ada, id).expect(409);
    expect(refused.body.error).toBe('radar_posting_added');
  });

  it('keeps an added posting when its job is deleted, and drops postings with their company', async () => {
    const id = await found(ada);
    const { body: job } = await add(ada, id).expect(201);
    await http.delete(`/jobs/${job.id}`).set('Cookie', ada.cookie).expect(204);
    expect((await inbox(ada, '?status=added'))[0]).toMatchObject({ id, jobId: null });

    const source = await dataSource.getRepository(RadarSource).findOneByOrFail({ userId: ada.id });
    await http.delete(`/radar/sources/${source.id}`).set('Cookie', ada.cookie).expect(204);
    expect(await dataSource.getRepository(RadarPosting).countBy({ userId: ada.id })).toBe(0);
  });

  it('answers 404 for a posting that does not exist', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await add(ada, missing).expect(404)).body.error).toBe('radar_posting_not_found');
    await dismiss(ada, missing).expect(404);
    await add(ada, 'not-a-uuid').expect(400);
  });

  it("deletes a user's postings with the user", async () => {
    await found(ada);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(RadarPosting).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never lists, adds or dismisses another user's posting", async () => {
      const id = await found(ada);

      expect(await inbox(grace)).toEqual([]);
      expect((await add(grace, id).expect(404)).body.error).toBe('radar_posting_not_found');
      await dismiss(grace, id).expect(404);
      expect(await dataSource.getRepository(Job).countBy({ userId: grace.id })).toBe(0);
      expect(await inbox(ada)).toEqual([expect.objectContaining({ id, status: 'new' })]);
    });

    it("keeps the admin out of other users' postings too", async () => {
      const id = await found(ada);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });
      expect(await inbox(grace)).toEqual([]);
      await add(grace, id).expect(404);
    });

    it('needs a session', async () => {
      const id = await found(ada);
      await http.post(`/radar/postings/${id}/add`).expect(401);
      await http.post(`/radar/postings/${id}/dismiss`).expect(401);
    });
  });
});
