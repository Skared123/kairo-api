import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { RadarCheckService } from '../src/radar/radar-check.service.js';
import { RadarScheduler } from '../src/radar/radar-scheduler.js';
import { RadarSettings } from '../src/radar/radar-settings.entity.js';
import { RadarSource } from '../src/radar/radar-source.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp, insertUser } from './create-test-app.js';
import { FakeJobBoards } from './fake-job-boards.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

const HOUR = 60 * 60 * 1000;

/** Decision 061: which users the daily check picks, against the fake boards (decision 062). */
describe('Radar schedule (e2e)', () => {
  const boards = new FakeJobBoards();
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let scheduler: RadarScheduler;
  let ada: SignedInUser;
  let grace: SignedInUser;

  beforeAll(() => boards.start());
  afterAll(() => boards.stop());

  beforeEach(async () => {
    boards.reset();
    ({ app, dataSource } = await createTestApp());
    scheduler = app.get(RadarScheduler);
    ({ ada, grace } = await createTwoUsers(app));
  });

  afterEach(async () => {
    await app.close();
  });

  /** A user watching one Lever board named after them, last checked `lastRunAgo` ms ago (or never). */
  async function watcher(userId: string, board: string, lastRunAgo?: number): Promise<void> {
    await dataSource.getRepository(RadarSource).save({ userId, provider: 'lever' as const, board, company: board });
    boards.answer('lever', board, []);
    if (lastRunAgo !== undefined) {
      await dataSource.getRepository(RadarSettings).save({ userId, lastRunAt: new Date(Date.now() - lastRunAgo) });
    }
  }

  const asked = () => boards.requests.map((path) => /postings\/([^?]+)/.exec(path)?.[1]).sort();

  it('checks the users never checked or last checked more than 24 hours ago', async () => {
    await watcher(ada.id, 'never-checked');
    await watcher(grace.id, 'checked-an-hour-ago', HOUR);
    const { email } = await insertUser(app, { name: 'Katherine Johnson', email: 'katherine@example.com' });
    const katherine = await dataSource.getRepository(User).findOneByOrFail({ email });
    await watcher(katherine.id, 'checked-yesterday', 25 * HOUR);

    expect(await scheduler.checkDueUsers()).toBe(2);
    // The never checked first, then the longest waiting.
    expect(boards.requests.map((path) => /postings\/([^?]+)/.exec(path)?.[1])).toEqual([
      'never-checked',
      'checked-yesterday',
    ]);

    // Both were just checked: the next look finds no one due.
    boards.reset();
    expect(await scheduler.checkDueUsers()).toBe(0);
    expect(boards.requests).toEqual([]);
  });

  it('leaves out users without companies, and deactivated accounts', async () => {
    const { email } = await insertUser(app, {
      name: 'Katherine Johnson',
      email: 'katherine@example.com',
      deactivatedAt: new Date(),
    });
    const deactivated = await dataSource.getRepository(User).findOneByOrFail({ email });
    await watcher(deactivated.id, 'deactivated');

    expect(await scheduler.checkDueUsers()).toBe(0);
    expect(boards.requests).toEqual([]);
    expect(await dataSource.getRepository(RadarSettings).countBy({ userId: ada.id })).toBe(0);
  });

  it('skips a user whose check is already running, and a look that starts while one runs', async () => {
    await watcher(ada.id, 'slow');
    await watcher(grace.id, 'quick');
    boards.answer('lever', 'slow', [], { delayMs: 500 });

    // A manual check of Ada's holds her lock while the schedule looks.
    const manual = request(app.getHttpServer())
      .post('/radar/check')
      .set('Cookie', ada.cookie)
      .then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const look = scheduler.checkDueUsers();
    expect(await scheduler.checkDueUsers()).toBe(0);
    expect(await look).toBe(1);
    expect((await manual).status).toBe(200);
  });

  it("keeps going when one user's check throws, and tries that user again at the next look", async () => {
    // Ada, never checked, comes first: her failure must not stop Grace's check.
    await watcher(ada.id, 'ada-board');
    await watcher(grace.id, 'grace-board', 25 * HOUR);
    const checks = app.get(RadarCheckService);
    const check = checks.check.bind(checks);
    const spy = vi
      .spyOn(checks, 'check')
      .mockImplementation((userId) => (userId === ada.id ? Promise.reject(new Error('Unexpected')) : check(userId)));

    try {
      expect(await scheduler.checkDueUsers()).toBe(1);
      expect(asked()).toEqual(['grace-board']);
    } finally {
      spy.mockRestore();
    }
    boards.reset();
    expect(await scheduler.checkDueUsers()).toBe(1);
    expect(asked()).toEqual(['ada-board']);
  });

  it('is not scheduled in tests (RADAR_AUTO_CHECK=false)', () => {
    const registry = app.get(SchedulerRegistry);
    expect(registry.getTimeouts()).toEqual([]);
    expect(registry.getIntervals()).toEqual([]);
  });
});
