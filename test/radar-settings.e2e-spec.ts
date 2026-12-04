import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { RadarSettings } from '../src/radar/radar-settings.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

const NO_FILTER = { includeKeywords: [], excludeKeywords: [], remoteOnly: false, lastRunAt: null };

/** Decision 060: one Radar filter per user. */
describe('Radar settings (e2e)', () => {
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

  const get = async (user: SignedInUser) =>
    (await http.get('/radar/settings').set('Cookie', user.cookie).expect(200)).body as Record<string, unknown>;

  const save = (user: SignedInUser, body: Record<string, unknown>) =>
    http.put('/radar/settings').set('Cookie', user.cookie).send(body);

  it('starts with no filter', async () => {
    expect(await get(ada)).toEqual(NO_FILTER);
  });

  it('saves and replaces the filter, keeping each word once', async () => {
    const saved = await save(ada, {
      includeKeywords: [' Engineer ', 'developer', 'ENGINEER', 'Ingeniería', 'ingenieria'],
      excludeKeywords: ['Manager'],
      remoteOnly: true,
    }).expect(200);
    expect(saved.body).toEqual({
      includeKeywords: ['Engineer', 'developer', 'Ingeniería'],
      excludeKeywords: ['Manager'],
      remoteOnly: true,
      lastRunAt: null,
    });
    expect(await get(ada)).toEqual(saved.body);

    await save(ada, { includeKeywords: [], excludeKeywords: [], remoteOnly: false }).expect(200);
    expect(await get(ada)).toEqual(NO_FILTER);
  });

  it('keeps when the last check ran when the filter changes', async () => {
    await save(ada, { includeKeywords: ['engineer'], excludeKeywords: [], remoteOnly: false }).expect(200);
    const lastRunAt = new Date('2026-12-02T15:00:00.000Z');
    await dataSource.getRepository(RadarSettings).update({ userId: ada.id }, { lastRunAt });

    await save(ada, { includeKeywords: ['developer'], excludeKeywords: [], remoteOnly: true }).expect(200);
    expect(await get(ada)).toMatchObject({ includeKeywords: ['developer'], lastRunAt: lastRunAt.toISOString() });
  });

  it('refuses anything but the whole filter, within its limits', async () => {
    const valid = { includeKeywords: ['engineer'], excludeKeywords: [], remoteOnly: false };
    await save(ada, { ...valid, remoteOnly: undefined }).expect(400);
    await save(ada, { ...valid, includeKeywords: [''] }).expect(400);
    await save(ada, { ...valid, includeKeywords: ['x'.repeat(51)] }).expect(400);
    await save(ada, { ...valid, excludeKeywords: Array.from({ length: 31 }, (_, i) => `word${i}`) }).expect(400);
    await save(ada, { ...valid, lastRunAt: '2026-12-02T15:00:00.000Z' }).expect(400);
    expect(await get(ada)).toEqual(NO_FILTER);
  });

  it("deletes a user's settings with the user", async () => {
    await save(ada, { includeKeywords: ['engineer'], excludeKeywords: [], remoteOnly: false }).expect(200);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(RadarSettings).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never shows or changes another user's filter", async () => {
      await save(ada, { includeKeywords: ['engineer'], excludeKeywords: ['manager'], remoteOnly: true }).expect(200);

      expect(await get(grace)).toEqual(NO_FILTER);
      await save(grace, { includeKeywords: ['designer'], excludeKeywords: [], remoteOnly: false }).expect(200);
      expect(await get(ada)).toMatchObject({ includeKeywords: ['engineer'], remoteOnly: true });
    });

    it("keeps the admin out of other users' filters too", async () => {
      await save(ada, { includeKeywords: ['engineer'], excludeKeywords: [], remoteOnly: true }).expect(200);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });
      expect(await get(grace)).toEqual(NO_FILTER);
    });

    it('needs a session', async () => {
      await http.get('/radar/settings').expect(401);
      await http
        .put('/radar/settings')
        .send({ includeKeywords: [], excludeKeywords: [], remoteOnly: false })
        .expect(401);
    });
  });
});
