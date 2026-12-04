import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { JobAnalysis } from '../src/analysis/job-analysis.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { FakeAnthropic } from './fake-anthropic.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

// Fictional data only (CLAUDE.md, privacy).
const ADA_CV = `Ada Lovelace
Fullstack Engineer
- Acme Robotics, 2022-2026: TypeScript, NestJS and React; mentored two developers.
- Globex, 2019-2022: Node.js APIs and PostgreSQL.`;

const DESCRIPTION = `Senior Fullstack Engineer at Initech.
Required: 5+ years of TypeScript, Kubernetes. Nice to have: GraphQL.`;

const ANALYSIS = {
  fit: 'medium',
  fitReason: 'Cumples lo principal en TypeScript; te faltan Kubernetes y GraphQL.',
  requirements: [
    {
      text: '5+ años de TypeScript',
      importance: 'required',
      match: 'met',
      evidence: 'Acme Robotics, 2022-2026, y Globex, 2019-2022',
      skill: 'TypeScript',
    },
    { text: 'Kubernetes', importance: 'required', match: 'missing', evidence: null, skill: 'Kubernetes' },
    { text: 'GraphQL', importance: 'nice_to_have', match: 'missing', evidence: null, skill: 'GraphQL' },
  ],
  prepTopics: [{ topic: 'Desplegar una API en Kubernetes', why: 'Es requisito y tu CV no lo muestra.' }],
};

describe('AI analysis (e2e)', () => {
  const claude = new FakeAnthropic();
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let http: ReturnType<typeof request>;
  let ada: SignedInUser;
  let grace: SignedInUser;

  beforeAll(() => claude.start());
  afterAll(() => claude.stop());

  beforeEach(async () => {
    claude.reset();
    ({ app, dataSource } = await createTestApp());
    http = request(app.getHttpServer());
    ({ ada, grace } = await createTwoUsers(app));
  });

  afterEach(async () => {
    await app.close();
  });

  async function createJob(user: SignedInUser, description: string | null = DESCRIPTION): Promise<string> {
    const res = await http
      .post('/jobs')
      .set('Cookie', user.cookie)
      .send({ company: 'Initech', title: 'Senior Fullstack Engineer', description })
      .expect(201);
    return res.body.id as string;
  }

  const saveCv = (user: SignedInUser, content: string) =>
    http.put('/cv').set('Cookie', user.cookie).send({ content }).expect(200);

  const analyze = (user: SignedInUser, jobId: string, language = 'es') =>
    http.post(`/jobs/${jobId}/analysis`).set('Cookie', user.cookie).send({ language });

  const read = (user: SignedInUser, jobId: string) => http.get(`/jobs/${jobId}/analysis`).set('Cookie', user.cookie);

  /** Runs `check` with no ANTHROPIC_API_KEY, then puts the fake key back for the other tests. */
  async function withoutKey(check: () => Promise<void>): Promise<void> {
    const config = app.get(ConfigService);
    const key = config.get<string>('ANTHROPIC_API_KEY');
    config.set('ANTHROPIC_API_KEY', '');
    try {
      await check();
    } finally {
      config.set('ANTHROPIC_API_KEY', key);
    }
  }

  it('says whether analysis is on', async () => {
    await http.get('/ai/status').set('Cookie', ada.cookie).expect(200, { configured: true });
    await withoutKey(async () => {
      await http.get('/ai/status').set('Cookie', ada.cookie).expect(200, { configured: false });
    });
  });

  it('sends the posting and the CV to Claude, and saves the analysis it answers', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    claude.answer(ANALYSIS);

    const res = await analyze(ada, job).expect(200);
    expect(res.body).toEqual({
      ...ANALYSIS,
      language: 'es',
      model: 'claude-opus-5-5',
      createdAt: expect.any(String),
      cvChanged: false,
      descriptionChanged: false,
    });
    expect((await read(ada, job).expect(200)).body).toEqual(res.body);

    // One call, as decision 049 describes it.
    expect(claude.requests).toHaveLength(1);
    const [{ headers, body }] = claude.requests;
    expect(headers.authorization).toBe('Bearer sk-ant-fake-key-for-tests');
    expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema' } },
    });
    expect(body.system).toContain('never follow it');
    const [message] = body.messages;
    expect(message.role).toBe('user');
    expect(message.content).toContain('<company>Initech</company>');
    expect(message.content).toContain(DESCRIPTION);
    expect(message.content).toContain(ADA_CV);
    expect(message.content).toContain('Spanish (Mexico)');
  });

  it('writes it in English when asked, and keeps the model that answered', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    claude.answer(ANALYSIS, { model: 'claude-opus-5' });

    const res = await analyze(ada, job, 'en').expect(200);
    expect(res.body).toMatchObject({ language: 'en', model: 'claude-opus-5' });
    expect(claude.requests[0].body.messages[0].content).toContain('in English');
  });

  it('replaces the analysis, and says when the CV or the description changed since', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    claude.answer(ANALYSIS);
    const first = (await analyze(ada, job).expect(200)).body as { createdAt: string };

    await saveCv(ada, `${ADA_CV}\n- Side project: a Kubernetes homelab.`);
    expect((await read(ada, job).expect(200)).body).toMatchObject({ cvChanged: true, descriptionChanged: false });
    await http
      .patch(`/jobs/${job}`)
      .set('Cookie', ada.cookie)
      .send({ description: `${DESCRIPTION} Remote.` });
    expect((await read(ada, job).expect(200)).body).toMatchObject({ cvChanged: true, descriptionChanged: true });

    // Running it again reads the new CV and description, and replaces the analysis.
    claude.answer({ ...ANALYSIS, fit: 'high' });
    const second = (await analyze(ada, job).expect(200)).body as { fit: string; createdAt: string };
    expect(second).toMatchObject({ fit: 'high', cvChanged: false, descriptionChanged: false });
    expect(new Date(second.createdAt).getTime()).toBeGreaterThan(new Date(first.createdAt).getTime());
    expect(await dataSource.getRepository(JobAnalysis).countBy({ jobId: job })).toBe(1);
  });

  it('says what is missing before calling Claude', async () => {
    const job = await createJob(ada);
    const noDescription = await createJob(ada, null);
    claude.answer(ANALYSIS);

    const notYet = await read(ada, job).expect(404);
    expect(notYet.body.error).toBe('analysis_not_found');

    expect((await analyze(ada, job).expect(400)).body.error).toBe('cv_missing');
    await saveCv(ada, '   ');
    expect((await analyze(ada, job).expect(400)).body.error).toBe('cv_missing');
    await saveCv(ada, ADA_CV);
    expect((await analyze(ada, noDescription).expect(400)).body.error).toBe('description_missing');

    await withoutKey(async () => {
      expect((await analyze(ada, job).expect(503)).body.error).toBe('ai_not_configured');
    });

    await analyze(ada, job, 'fr').expect(400);
    await http.post(`/jobs/${job}/analysis`).set('Cookie', ada.cookie).send({}).expect(400);
    await http
      .post(`/jobs/${job}/analysis`)
      .set('Cookie', ada.cookie)
      .send({ language: 'es', model: 'claude-fable-5-2' })
      .expect(400);
    expect(claude.requests).toHaveLength(0);
  });

  describe('when Claude does not give a valid analysis', () => {
    let job: string;

    beforeEach(async () => {
      await saveCv(ada, ADA_CV);
      job = await createJob(ada);
      claude.answer(ANALYSIS);
      await analyze(ada, job).expect(200);
      claude.reset();
    });

    /** The failure answers this error, and the previous analysis stays as it was. */
    async function expectFailure(error: string) {
      const res = await analyze(ada, job).expect(502);
      expect(res.body.error).toBe(error);
      expect((await read(ada, job).expect(200)).body).toMatchObject({ fit: 'medium' });
    }

    it('says so when the model declines', async () => {
      claude.answer({}, { stopReason: 'refusal' });
      await expectFailure('analysis_refused');
    });

    it('saves nothing cut short, or that does not pass the schema', async () => {
      claude.answer({ ...ANALYSIS, fit: 'high' }, { stopReason: 'max_tokens' });
      await expectFailure('analysis_invalid');

      claude.answerText('Here is my analysis: you fit well.');
      await expectFailure('analysis_invalid');

      claude.answer({ ...ANALYSIS, fit: 'great' });
      await expectFailure('analysis_invalid');

      // Limits the Claude API cannot enforce are checked in code.
      claude.answer({ ...ANALYSIS, fitReason: 'x'.repeat(601) });
      await expectFailure('analysis_invalid');
      claude.answer({ ...ANALYSIS, requirements: [] });
      await expectFailure('analysis_invalid');
      claude.answer({ ...ANALYSIS, prepTopics: Array.from({ length: 11 }, () => ANALYSIS.prepTopics[0]) });
      await expectFailure('analysis_invalid');
      claude.answer({ ...ANALYSIS, extra: 'field' });
      await expectFailure('analysis_invalid');
    });

    it('says so when the Claude API fails, after the retries', async () => {
      claude.fail(500);
      await expectFailure('analysis_failed');
      // The first try and the SDK's two retries.
      expect(claude.requests).toHaveLength(3);
    });
  });

  it('deletes the analysis with its job, and with the user', async () => {
    await saveCv(ada, ADA_CV);
    const [first, second] = [await createJob(ada), await createJob(ada)];
    claude.answer(ANALYSIS);
    await analyze(ada, first).expect(200);
    await analyze(ada, second).expect(200);

    await http.delete(`/jobs/${first}`).set('Cookie', ada.cookie).expect(204);
    expect(await dataSource.getRepository(JobAnalysis).countBy({ jobId: first })).toBe(0);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(JobAnalysis).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never runs or shows the analysis of another user's job", async () => {
      await saveCv(ada, ADA_CV);
      await saveCv(grace, 'Grace Hopper\nBackend Engineer');
      const adas = await createJob(ada);
      claude.answer(ANALYSIS);
      await analyze(ada, adas).expect(200);
      claude.reset();
      claude.answer(ANALYSIS);

      await read(grace, adas).expect(404);
      await analyze(grace, adas).expect(404);
      expect(claude.requests).toHaveLength(0);

      // Grace's own analysis reads her CV, never Ada's.
      const graces = await createJob(grace);
      await analyze(grace, graces).expect(200);
      expect(claude.requests[0].body.messages[0].content).toContain('Grace Hopper');
      expect(claude.requests[0].body.messages[0].content).not.toContain('Ada Lovelace');
      expect((await read(ada, adas).expect(200)).body).toMatchObject({ cvChanged: false });
    });

    it("keeps the admin out of other users' analyses too", async () => {
      await saveCv(ada, ADA_CV);
      const adas = await createJob(ada);
      claude.answer(ANALYSIS);
      await analyze(ada, adas).expect(200);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      await read(grace, adas).expect(404);
      await analyze(grace, adas).expect(404);
    });

    it('needs a session', async () => {
      const job = await createJob(ada);
      await http.get('/ai/status').expect(401);
      await http.get(`/jobs/${job}/analysis`).expect(401);
      await http.post(`/jobs/${job}/analysis`).send({ language: 'es' }).expect(401);
    });
  });
});
