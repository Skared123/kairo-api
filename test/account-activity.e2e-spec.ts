import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { AccountEvent } from '../src/account-activity/account-event.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp, insertUser, sessionCookie } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

interface AccountEventBody {
  id: string;
  type: 'password_reset' | 'password_changed';
  occurredAt: string;
  seenAt: string | null;
}

/** Decision 055: every reset by the admin and every change by the user is recorded, and only the user reads it. */
describe('Account activity (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let http: ReturnType<typeof request>;
  let ada: SignedInUser;
  let grace: SignedInUser;
  let adminCookie: string;

  beforeEach(async () => {
    ({ app, dataSource } = await createTestApp());
    http = request(app.getHttpServer());
    ({ ada, grace } = await createTwoUsers(app));
    const admin = await insertUser(app, { name: 'Katherine Johnson', email: 'katherine@example.com', role: 'admin' });
    adminCookie = await signIn(admin);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signIn(credentials: { email: string; password: string }): Promise<string> {
    const res = await http.post('/auth/sign-in').send(credentials).expect(200);
    return sessionCookie(res.headers['set-cookie']);
  }

  const activity = async (cookie: string) =>
    (await http.get('/account/activity').set('Cookie', cookie).expect(200)).body as AccountEventBody[];

  /** The admin resets the user's password; returns the temporary one. */
  const reset = async (user: SignedInUser) =>
    (await http.post(`/admin/users/${user.id}/password`).set('Cookie', adminCookie).expect(200)).body
      .temporaryPassword as string;

  /** Changes the password of whoever holds the cookie; returns the cookie of the rotated session. */
  async function changePassword(cookie: string, currentPassword: string, newPassword: string): Promise<string> {
    const res = await http
      .post('/auth/password')
      .set('Cookie', cookie)
      .send({ currentPassword, newPassword })
      .expect(200);
    return sessionCookie(res.headers['set-cookie']);
  }

  const countEvents = (userId: string) => dataSource.getRepository(AccountEvent).countBy({ userId });

  it('starts empty', async () => {
    expect(await activity(ada.cookie)).toEqual([]);
  });

  it('records a reset, and the change that follows it, newest first', async () => {
    const temporaryPassword = await reset(ada);
    expect(await countEvents(ada.id)).toBe(1);

    // Signed in with the temporary password, the activity waits for the forced change like every other route.
    const pending = await signIn({ email: ada.email, password: temporaryPassword });
    const blocked = await http.get('/account/activity').set('Cookie', pending).expect(403);
    expect(blocked.body.error).toBe('password_change_required');
    await http.post('/account/activity/seen').set('Cookie', pending).expect(403);

    const cookie = await changePassword(pending, temporaryPassword, 'a brand new passphrase');
    const events = await activity(cookie);
    expect(events).toEqual([
      { id: expect.any(String), type: 'password_changed', occurredAt: expect.any(String), seenAt: null },
      { id: expect.any(String), type: 'password_reset', occurredAt: expect.any(String), seenAt: null },
    ]);
    expect(new Date(events[0].occurredAt).getTime()).toBeGreaterThan(new Date(events[1].occurredAt).getTime());
  });

  it('records a change the user makes on their own', async () => {
    const cookie = await changePassword(ada.cookie, 'another long passphrase', 'a brand new passphrase');
    expect(await activity(cookie)).toEqual([
      { id: expect.any(String), type: 'password_changed', occurredAt: expect.any(String), seenAt: null },
    ]);
  });

  it('records nothing when the change or the reset fails', async () => {
    await http
      .post('/auth/password')
      .set('Cookie', ada.cookie)
      .send({ currentPassword: 'not my password', newPassword: 'a brand new passphrase' })
      .expect(400);
    await http
      .post('/admin/users/00000000-0000-4000-8000-000000000000/password')
      .set('Cookie', adminCookie)
      .expect(404);
    expect(await dataSource.getRepository(AccountEvent).count()).toBe(0);
  });

  it('dismisses the notice of every unseen reset, and keeps the events', async () => {
    await reset(ada);
    await reset(ada);
    const temporaryPassword = await reset(ada);
    const cookie = await signIn({ email: ada.email, password: temporaryPassword });
    const changed = await changePassword(cookie, temporaryPassword, 'a brand new passphrase');

    await http.post('/account/activity/seen').set('Cookie', changed).expect(204);
    const events = await activity(changed);
    expect(events).toHaveLength(4);
    for (const event of events) {
      expect(event.seenAt === null).toBe(event.type === 'password_changed');
    }

    // Again, nothing changes: the resets keep the date they were first seen.
    await http.post('/account/activity/seen').set('Cookie', changed).expect(204);
    expect(await activity(changed)).toEqual(events);
  });

  it('deletes the events with the user', async () => {
    await reset(ada);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await countEvents(ada.id)).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never shows or dismisses another user's events", async () => {
      await reset(ada);
      // A reset of Ada's records nothing on Grace's account.
      expect(await activity(grace.cookie)).toEqual([]);

      await http.post('/account/activity/seen').set('Cookie', grace.cookie).expect(204);
      const [event] = await dataSource.getRepository(AccountEvent).findBy({ userId: ada.id });
      expect(event.seenAt).toBeNull();
    });

    it("keeps the admin out of other users' events too", async () => {
      await reset(ada);
      expect(await activity(adminCookie)).toEqual([]);
      await http.post('/account/activity/seen').set('Cookie', adminCookie).expect(204);
      expect((await dataSource.getRepository(AccountEvent).findBy({ userId: ada.id }))[0].seenAt).toBeNull();
    });

    it('needs a session', async () => {
      await http.get('/account/activity').expect(401);
      await http.post('/account/activity/seen').expect(401);
    });
  });
});
