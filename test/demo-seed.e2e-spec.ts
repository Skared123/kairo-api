import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm';
import { ContactInteraction } from '../src/contacts/contact-interaction.entity.js';
import { Contact } from '../src/contacts/contact.entity.js';
import { JobContact } from '../src/contacts/job-contact.entity.js';
import { UserCv } from '../src/cv/user-cv.entity.js';
import { buildDemoData, DEMO_ACCOUNT } from '../src/database/demo/demo-data.js';
import { DemoSeedRefused, seedDemo } from '../src/database/demo/seed-demo.js';
import { JobCriteria } from '../src/jobs/job-criteria.entity.js';
import { JobStageChange } from '../src/jobs/job-stage-change.entity.js';
import { Job } from '../src/jobs/job.entity.js';
import { LearningItem } from '../src/learning/learning-item.entity.js';
import { Task } from '../src/tasks/task.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp, insertUser, sessionCookie } from './create-test-app.js';

const TODAY = new Date(2026, 11, 1);
const data = buildDemoData(TODAY);

/** Decision 056: `pnpm seed:demo` creates a demo account of its own, and never touches another account. */
describe('Demo seed (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let http: ReturnType<typeof request>;

  beforeEach(async () => {
    ({ app, dataSource } = await createTestApp());
    http = request(app.getHttpServer());
  });

  afterEach(async () => {
    await app.close();
  });

  const users = () => dataSource.getRepository(User);
  const count = <T extends ObjectLiteral>(entity: EntityTarget<T>, where: Partial<T> = {}) =>
    dataSource.getRepository(entity).countBy(where as never);

  async function signIn(credentials: { email: string; password: string }): Promise<string> {
    const res = await http.post('/auth/sign-in').send(credentials).expect(200);
    return sessionCookie(res.headers['set-cookie']);
  }

  /** The admin, with a job of their own the seed must leave alone. */
  async function adminWithAJob(): Promise<{ id: string; cookie: string }> {
    const credentials = await insertUser(app, { name: 'Ada Lovelace', email: 'ada@example.com', role: 'admin' });
    const cookie = await signIn(credentials);
    await http.post('/jobs').set('Cookie', cookie).send({ company: 'Analytical Engines', title: 'Engineer' }).expect(201);
    const { id } = await users().findOneByOrFail({ email: credentials.email });
    return { id, cookie };
  }

  it('refuses before the first admin exists, and creates nothing', async () => {
    await insertUser(app, { role: 'user' });
    await expect(seedDemo(app, TODAY)).rejects.toThrow(DemoSeedRefused);
    expect(await users().existsBy({ email: DEMO_ACCOUNT.email })).toBe(false);
  });

  it("refuses when the demo address belongs to another account, and leaves it alone", async () => {
    await adminWithAJob();
    await insertUser(app, { name: 'Not a demo', email: DEMO_ACCOUNT.email, role: 'user' });

    await expect(seedDemo(app, TODAY)).rejects.toThrow(DemoSeedRefused);
    const account = await users().findOneByOrFail({ email: DEMO_ACCOUNT.email });
    expect(account).toMatchObject({ name: 'Not a demo', isDemo: false });
    expect(await count(Job, { userId: account.id })).toBe(0);
  });

  it('creates the demo account with a temporary password, marked as the demo', async () => {
    await adminWithAJob();
    const { email, temporaryPassword } = await seedDemo(app, TODAY);

    expect(email).toBe(DEMO_ACCOUNT.email);
    const account = await users().findOneByOrFail({ email });
    expect(account).toMatchObject({ name: DEMO_ACCOUNT.name, role: 'user', isDemo: true, mustChangePassword: true });

    // Signed in with the temporary password: the session says it is the demo, and the change comes first.
    const cookie = await signIn({ email, password: temporaryPassword });
    const me = await http.get('/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body).toMatchObject({ email, isDemo: true, mustChangePassword: true });
    await http.get('/jobs').set('Cookie', cookie).expect(403);
  });

  it('fills the demo account with every area, through the same rules as the routes', async () => {
    await adminWithAJob();
    await seedDemo(app, TODAY);
    const { id: userId } = await users().findOneByOrFail({ email: DEMO_ACCOUNT.email });

    expect(await count(Job, { userId })).toBe(data.jobs.length);
    const stages = data.jobs.reduce((total, job) => total + job.stages.length, 0);
    expect(await dataSource.getRepository(JobStageChange).countBy({ job: { userId } })).toBe(stages);
    const acme = await dataSource.getRepository(Job).findOneByOrFail({ userId, company: 'Acme Robotics' });
    expect(acme).toMatchObject({ status: 'interviewing', nextFollowUpOn: '2026-12-01' });

    expect(await count(Task, { userId })).toBe(data.tasks.length);
    const done = await dataSource.getRepository(Task).findBy({ userId });
    expect(done.filter((task) => task.doneAt).length).toBe(data.tasks.filter((task) => task.done).length);

    expect(await count(Contact, { userId })).toBe(data.contacts.length);
    const links = data.contacts.reduce((total, contact) => total + contact.jobs.length, 0);
    expect(await dataSource.getRepository(JobContact).countBy({ job: { userId } })).toBe(links);
    const interactions = data.contacts.reduce((total, contact) => total + contact.interactions.length, 0);
    expect(await dataSource.getRepository(ContactInteraction).countBy({ contact: { userId } })).toBe(interactions);

    expect(await count(LearningItem, { userId })).toBe(data.learning.length);
    expect(await count(LearningItem, { userId, isFocus: true })).toBe(1);
    expect((await dataSource.getRepository(UserCv).findOneByOrFail({ userId })).content).toBe(data.cv);
    expect(await dataSource.getRepository(JobCriteria).findOneByOrFail({ userId })).toMatchObject({ remoteOnly: true });
  });

  it('starts over when run again, and never touches another account', async () => {
    const admin = await adminWithAJob();
    await seedDemo(app, TODAY);
    const first = await users().findOneByOrFail({ email: DEMO_ACCOUNT.email });

    await seedDemo(app, TODAY);
    const second = await users().findOneByOrFail({ email: DEMO_ACCOUNT.email });
    expect(second.id).not.toBe(first.id);
    expect(await count(Job, { userId: first.id })).toBe(0);
    expect(await count(Job, { userId: second.id })).toBe(data.jobs.length);
    expect(await count(User, { isDemo: true })).toBe(1);

    // The admin keeps their job, and sees nothing of the demo's.
    expect(await count(Job, { userId: admin.id })).toBe(1);
    const jobs = (await http.get('/jobs').set('Cookie', admin.cookie).expect(200)).body as { company: string }[];
    expect(jobs.map((job) => job.company)).toEqual(['Analytical Engines']);
  });
});
