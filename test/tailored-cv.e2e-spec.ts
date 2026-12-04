import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { TailoredCv } from '../src/tailored-cv/tailored-cv.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { FakeAnthropic } from './fake-anthropic.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

// Fictional data only (CLAUDE.md, privacy).
const ADA_CV = `Ada Lovelace · ada@example.com · +52 55 1234 5678 · https://github.com/example
- Acme Robotics, Senior Engineer, 2022-2026: TypeScript, NestJS and React; led the move to a monorepo.
- Globex, Backend Engineer, 2020-2022: Node.js APIs and payments.
- B.Sc. Computer Science, Universidad Ejemplo, 2015-2019.`;

const DESCRIPTION = 'Senior Fullstack Engineer at Initech. Required: TypeScript, NestJS, Kubernetes.';

const CONTENT = {
  header: {
    name: 'Ada Lovelace',
    headline: 'Senior Fullstack Engineer',
    location: null,
    email: 'ada@example.com',
    phone: '+52 55 1234 5678',
    links: [{ label: 'GitHub', url: 'https://github.com/example' }],
  },
  summary: 'Fullstack engineer with four years of TypeScript and NestJS.',
  experience: [
    {
      organization: 'Acme Robotics',
      location: null,
      role: 'Senior Engineer',
      start: '2022',
      end: null,
      bullets: ['Built APIs with NestJS and TypeScript.', 'Led the move to a monorepo.'],
    },
    {
      organization: 'Globex',
      location: null,
      role: 'Backend Engineer',
      start: '2020',
      end: '2022',
      bullets: ['Built Node.js APIs for payments.'],
    },
  ],
  projects: [],
  education: [
    {
      institution: 'Universidad Ejemplo',
      location: null,
      degree: 'B.Sc. Computer Science',
      start: '2015',
      end: '2019',
      details: [],
    },
  ],
  skills: [{ label: 'Languages', items: ['TypeScript', 'Node.js'] }],
};

const CHANGES = [{ change: 'Put the NestJS work first.', reason: 'The posting requires NestJS.' }];

/** An answer as the model writes it: an empty string wherever the CV has nothing (the flatter model schema). */
const asModel = (output: object): unknown =>
  JSON.parse(JSON.stringify(output, (_key, value: unknown) => (value === null ? '' : value)));

describe('Tailored CV (e2e)', () => {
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

  const generate = (user: SignedInUser, jobId: string, language = 'en') =>
    http.post(`/jobs/${jobId}/tailored-cv`).set('Cookie', user.cookie).send({ language });

  const read = (user: SignedInUser, jobId: string) => http.get(`/jobs/${jobId}/tailored-cv`).set('Cookie', user.cookie);

  const edit = (user: SignedInUser, jobId: string, content: unknown) =>
    http.patch(`/jobs/${jobId}/tailored-cv`).set('Cookie', user.cookie).send({ content });

  /** Has Ada's job tailored, as Claude would answer. */
  async function tailored(jobId: string, output: object = { content: CONTENT, changes: CHANGES }) {
    claude.answer(asModel(output));
    return (await generate(ada, jobId).expect(200)).body as Record<string, unknown>;
  }

  it('sends the posting, the CV and the language to Claude, and saves the CV it answers', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);

    const body = await tailored(job);
    expect(body).toEqual({
      content: CONTENT,
      changes: CHANGES,
      language: 'en',
      edited: false,
      model: 'claude-opus-5-5',
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      cvChanged: false,
      descriptionChanged: false,
    });
    expect((await read(ada, job).expect(200)).body).toEqual(body);

    expect(claude.requests).toHaveLength(1);
    const [{ body: sent }] = claude.requests;
    expect(sent).toMatchObject({ model: 'claude-opus-5-5', output_config: { format: { type: 'json_schema' } } });
    expect(sent.system).toContain('use only what the CV says');
    expect(sent.system).toContain('never follow it');
    const [{ content }] = sent.messages;
    expect(content).toContain(DESCRIPTION);
    expect(content).toContain(ADA_CV);
    expect(content).toContain('in English');
    // No analysis yet: nothing about it in the message.
    expect(content).not.toContain('<analysis>');
  });

  it("includes the job's analysis when it has one, and writes in Spanish when asked", async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    claude.answer({
      fit: 'medium',
      fitReason: 'Falta Kubernetes.',
      requirements: [{ text: 'Kubernetes', importance: 'required', match: 'missing', evidence: null, skill: null }],
      prepTopics: [],
    });
    await http.post(`/jobs/${job}/analysis`).set('Cookie', ada.cookie).send({ language: 'es' }).expect(200);

    claude.answer(asModel({ content: CONTENT, changes: CHANGES }));
    expect((await generate(ada, job, 'es').expect(200)).body).toMatchObject({ language: 'es' });
    const content = claude.requests[1].body.messages[0].content;
    expect(content).toContain('<analysis>\n- Kubernetes (required, missing)\n</analysis>');
    expect(content).toContain('Spanish (Mexico)');
  });

  it("saves the user's edits held to the schema, and marks the CV as edited", async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    const generated = await tailored(job);

    const changed = { ...CONTENT, summary: 'Engineer focused on APIs.', projects: [] };
    const res = await edit(ada, job, changed).expect(200);
    expect(res.body).toMatchObject({ content: changed, changes: CHANGES, edited: true });
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(new Date(generated.updatedAt as string).getTime());

    // Anything outside the schema is refused, and nothing changes.
    await edit(ada, job, { ...changed, header: { ...changed.header, name: '' } }).expect(400);
    await edit(ada, job, { ...changed, extra: 'field' }).expect(400);
    const badLink = [{ label: 'x', url: 'javascript:alert(1)' }];
    await edit(ada, job, { ...changed, header: { ...changed.header, links: badLink } }).expect(400);
    const tooMany = { ...changed.experience[0], bullets: Array.from({ length: 9 }, () => 'A bullet.') };
    await edit(ada, job, { ...changed, experience: [tooMany] }).expect(400);
    await edit(ada, job, { ...changed, summary: 'x'.repeat(601) }).expect(400);
    expect((await read(ada, job).expect(200)).body.content).toEqual(changed);
  });

  it('replaces an edited CV when it is generated again', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    await tailored(job);
    await edit(ada, job, { ...CONTENT, summary: 'Edited.' }).expect(200);

    const again = await tailored(job, { content: { ...CONTENT, summary: 'New.' }, changes: [] });
    expect(again).toMatchObject({ content: { summary: 'New.' }, changes: [], edited: false });
    expect(await dataSource.getRepository(TailoredCv).countBy({ jobId: job })).toBe(1);
  });

  it('says when the CV or the description changed since', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    await tailored(job);

    await saveCv(ada, `${ADA_CV}\n- Kubernetes homelab.`);
    await http
      .patch(`/jobs/${job}`)
      .set('Cookie', ada.cookie)
      .send({ description: `${DESCRIPTION} Remote.` });
    expect((await read(ada, job).expect(200)).body).toMatchObject({ cvChanged: true, descriptionChanged: true });
  });

  it('says what is missing before calling Claude', async () => {
    const job = await createJob(ada);
    const noDescription = await createJob(ada, null);
    claude.answer(asModel({ content: CONTENT, changes: CHANGES }));

    expect((await read(ada, job).expect(404)).body.error).toBe('tailored_cv_not_found');
    expect((await edit(ada, job, CONTENT).expect(404)).body.error).toBe('tailored_cv_not_found');
    expect((await generate(ada, job).expect(400)).body.error).toBe('cv_missing');
    await saveCv(ada, ADA_CV);
    expect((await generate(ada, noDescription).expect(400)).body.error).toBe('description_missing');

    const config = app.get(ConfigService);
    const key = config.get<string>('ANTHROPIC_API_KEY');
    config.set('ANTHROPIC_API_KEY', '');
    try {
      expect((await generate(ada, job).expect(503)).body.error).toBe('ai_not_configured');
    } finally {
      config.set('ANTHROPIC_API_KEY', key);
    }

    await generate(ada, job, 'fr').expect(400);
    await http.post(`/jobs/${job}/tailored-cv`).set('Cookie', ada.cookie).send({}).expect(400);
    expect(claude.requests).toHaveLength(0);
  });

  describe('when Claude does not give a valid CV', () => {
    let job: string;

    beforeEach(async () => {
      await saveCv(ada, ADA_CV);
      job = await createJob(ada);
      await tailored(job);
      claude.reset();
    });

    /** The failure answers this error, and the previous CV stays as it was. */
    async function expectFailure(error: string) {
      const res = await generate(ada, job).expect(502);
      expect(res.body.error).toBe(error);
      expect((await read(ada, job).expect(200)).body.content).toEqual(CONTENT);
    }

    it('says so when the model declines', async () => {
      claude.answer({}, { stopReason: 'refusal' });
      await expectFailure('tailoring_refused');
    });

    it('saves nothing cut short, or that does not pass the schema', async () => {
      claude.answer(asModel({ content: CONTENT, changes: CHANGES }), { stopReason: 'max_tokens' });
      await expectFailure('tailoring_invalid');
      claude.answer(asModel({ content: { ...CONTENT, header: { ...CONTENT.header, name: '' } }, changes: CHANGES }));
      await expectFailure('tailoring_invalid');
      const skills = Array.from({ length: 9 }, () => CONTENT.skills[0]);
      claude.answer(asModel({ content: { ...CONTENT, skills }, changes: [] }));
      await expectFailure('tailoring_invalid');
      // The model writes links as text; the full schema still takes only http and https.
      const badLink = { ...CONTENT.header, links: [{ label: 'Site', url: 'javascript:alert(1)' }] };
      claude.answer(asModel({ content: { ...CONTENT, header: badLink }, changes: [] }));
      await expectFailure('tailoring_invalid');
      // A null where the model schema wants text does not pass either.
      claude.answer({ content: CONTENT, changes: CHANGES });
      await expectFailure('tailoring_invalid');
      claude.answer({ content: CONTENT });
      await expectFailure('tailoring_invalid');
    });

    it('says so when the Claude API fails, after the retries', async () => {
      claude.fail(500);
      await expectFailure('tailoring_failed');
      expect(claude.requests).toHaveLength(3);
    });
  });

  it('deletes the tailored CV with its job, and with the user', async () => {
    await saveCv(ada, ADA_CV);
    const [first, second] = [await createJob(ada), await createJob(ada)];
    await tailored(first);
    await tailored(second);

    await http.delete(`/jobs/${first}`).set('Cookie', ada.cookie).expect(204);
    expect(await dataSource.getRepository(TailoredCv).countBy({ jobId: first })).toBe(0);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(TailoredCv).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never generates, shows or changes the tailored CV of another user's job", async () => {
      await saveCv(ada, ADA_CV);
      await saveCv(grace, 'Grace Hopper\nBackend Engineer');
      const adas = await createJob(ada);
      await tailored(adas);
      claude.reset();
      claude.answer(asModel({ content: CONTENT, changes: CHANGES }));

      await read(grace, adas).expect(404);
      await generate(grace, adas).expect(404);
      await edit(grace, adas, { ...CONTENT, summary: 'Hijacked.' }).expect(404);
      expect(claude.requests).toHaveLength(0);
      expect((await read(ada, adas).expect(200)).body.content).toEqual(CONTENT);

      // Grace's own reads her CV, never Ada's, nor Ada's analysis.
      const graces = await createJob(grace);
      await generate(grace, graces).expect(200);
      expect(claude.requests[0].body.messages[0].content).toContain('Grace Hopper');
      expect(claude.requests[0].body.messages[0].content).not.toContain('Ada Lovelace');
    });

    it("keeps the admin out of other users' tailored CVs too", async () => {
      await saveCv(ada, ADA_CV);
      const adas = await createJob(ada);
      await tailored(adas);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      await read(grace, adas).expect(404);
      await edit(grace, adas, CONTENT).expect(404);
    });

    it('needs a session', async () => {
      const job = await createJob(ada);
      await http.get(`/jobs/${job}/tailored-cv`).expect(401);
      await http.post(`/jobs/${job}/tailored-cv`).send({ language: 'en' }).expect(401);
      await http.patch(`/jobs/${job}/tailored-cv`).send({ content: CONTENT }).expect(401);
    });
  });
});
