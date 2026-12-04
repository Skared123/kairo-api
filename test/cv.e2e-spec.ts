import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { UserCv } from '../src/cv/user-cv.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

// A fictional CV: real ones never go into the repository (CLAUDE.md, privacy).
const ADA_CV = `Ada Lovelace
Fullstack Engineer

Experience
- Acme Robotics, 2022-2026: TypeScript, NestJS and React.
- Globex, 2019-2022: Node.js APIs and PostgreSQL.`;

describe('CV (e2e)', () => {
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

  const getCv = async (user: SignedInUser) =>
    (await http.get('/cv').set('Cookie', user.cookie).expect(200)).body as {
      content: string;
      updatedAt: string | null;
    };

  const saveCv = (user: SignedInUser, body: Record<string, unknown>) =>
    http.put('/cv').set('Cookie', user.cookie).send(body);

  it('starts empty, before the first save', async () => {
    expect(await getCv(ada)).toEqual({ content: '', updatedAt: null });
  });

  it('saves the CV without the spaces around it, replaces it and clears it', async () => {
    const saved = await saveCv(ada, { content: `\n  ${ADA_CV}  \n` }).expect(200);
    expect(saved.body).toEqual({ content: ADA_CV, updatedAt: expect.any(String) });
    expect(await getCv(ada)).toEqual(saved.body);

    await saveCv(ada, { content: 'Ada Lovelace\nStaff Engineer' }).expect(200);
    expect((await getCv(ada)).content).toBe('Ada Lovelace\nStaff Engineer');

    // Empty clears it: the analysis will then ask for a CV.
    await saveCv(ada, { content: '   ' }).expect(200);
    expect((await getCv(ada)).content).toBe('');
  });

  it('takes a CV up to 50,000 characters, and refuses anything else', async () => {
    await saveCv(ada, { content: 'x'.repeat(50_000) }).expect(200);
    await saveCv(ada, { content: 'x'.repeat(50_001) }).expect(400);
    await saveCv(ada, {}).expect(400);
    await saveCv(ada, { content: 42 }).expect(400);
    await saveCv(ada, { content: ADA_CV, userId: grace.id }).expect(400);
    expect((await getCv(ada)).content).toBe('x'.repeat(50_000));
  });

  it("deletes a user's CV with the user", async () => {
    await saveCv(ada, { content: ADA_CV }).expect(200);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(UserCv).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never shows or changes another user's CV", async () => {
      await saveCv(ada, { content: ADA_CV }).expect(200);

      // Grace has her own, empty, and saving it leaves Ada's alone.
      expect(await getCv(grace)).toEqual({ content: '', updatedAt: null });
      await saveCv(grace, { content: 'Grace Hopper\nBackend Engineer' }).expect(200);
      expect((await getCv(ada)).content).toBe(ADA_CV);
      expect((await getCv(grace)).content).toBe('Grace Hopper\nBackend Engineer');
    });

    it("keeps the admin out of other users' CVs too", async () => {
      await saveCv(ada, { content: ADA_CV }).expect(200);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      expect(await getCv(grace)).toEqual({ content: '', updatedAt: null });
      expect((await getCv(ada)).content).toBe(ADA_CV);
    });

    it('needs a session', async () => {
      await http.get('/cv').expect(401);
      await http.put('/cv').send({ content: ADA_CV }).expect(401);
    });
  });
});
