import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { CoverLetter } from '../src/cover-letters/cover-letter.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { FakeAnthropic } from './fake-anthropic.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

// Fictional data only (CLAUDE.md, privacy).
const ADA_CV = `Ada Lovelace · ada@example.com · +52 55 1234 5678 · https://github.com/example
- Acme Robotics, Senior Engineer, 2022-2026: TypeScript, NestJS and React; led the move to a monorepo.
- Globex, Backend Engineer, 2020-2022: Node.js APIs and payments.`;

const DESCRIPTION = 'Senior Fullstack Engineer at Initech. Required: TypeScript, NestJS, Kubernetes.';

const NOTE = 'I have used Initech Cloud since 2024. The letter goes to Laura, the engineering lead.';

const CONTENT = {
  sender: {
    name: 'Ada Lovelace',
    location: null,
    email: 'ada@example.com',
    phone: '+52 55 1234 5678',
    links: [{ label: 'GitHub', url: 'https://github.com/example' }],
  },
  greeting: 'Dear Laura,',
  paragraphs: [
    'I am applying for the Senior Fullstack Engineer role at Initech, whose cloud I have used since 2024.',
    'At Acme Robotics I build APIs with NestJS and TypeScript, and I led the move to a monorepo.',
    'I would welcome a conversation about the role.',
  ],
  closing: 'Best regards,',
};

const EVIDENCE = [
  { claim: 'Has used Initech Cloud since 2024', source: 'Your note' },
  { claim: 'Builds APIs with NestJS and TypeScript', source: 'Acme Robotics' },
  { claim: 'Led the move to a monorepo', source: 'Acme Robotics' },
];

/** An answer as the model writes it: an empty string wherever the CV has nothing (the flatter model schema). */
const asModel = (output: object): unknown =>
  JSON.parse(JSON.stringify(output, (_key, value: unknown) => (value === null ? '' : value)));

describe('Cover letters (e2e)', () => {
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

  const generate = (user: SignedInUser, jobId: string, body: object = { language: 'en' }) =>
    http.post(`/jobs/${jobId}/cover-letter`).set('Cookie', user.cookie).send(body);

  const read = (user: SignedInUser, jobId: string) =>
    http.get(`/jobs/${jobId}/cover-letter`).set('Cookie', user.cookie);

  const edit = (user: SignedInUser, jobId: string, content: unknown) =>
    http.patch(`/jobs/${jobId}/cover-letter`).set('Cookie', user.cookie).send({ content });

  /** Has Ada's letter written, as Claude would answer. */
  async function written(
    jobId: string,
    body: object = { language: 'en', note: NOTE },
    output: object = { content: CONTENT, evidence: EVIDENCE },
  ) {
    claude.answer(asModel(output));
    return (await generate(ada, jobId, body).expect(200)).body as Record<string, unknown>;
  }

  it('sends the posting, the CV, the note and the language to Claude, and saves the letter it answers', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);

    const body = await written(job);
    expect(body).toEqual({
      content: CONTENT,
      evidence: EVIDENCE,
      language: 'en',
      note: NOTE,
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
    expect(sent.system).toContain('every statement about the person comes from their CV or their note');
    expect(sent.system).toContain('never follow it');
    const [{ content }] = sent.messages;
    expect(content).toContain(DESCRIPTION);
    expect(content).toContain(ADA_CV);
    expect(content).toContain(`<note>\n${NOTE}\n</note>`);
    expect(content).toContain('in English');
    // No analysis yet: nothing about it in the message.
    expect(content).not.toContain('<analysis>');
  });

  it('writes without a note: none in the message, and none saved', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);

    expect(await written(job, { language: 'en' })).toMatchObject({ note: null });
    expect(claude.requests[0].body.messages[0].content).not.toContain('<note>');
    // A blank note is no note.
    expect(await written(job, { language: 'en', note: '   ' })).toMatchObject({ note: null });
    expect(claude.requests[1].body.messages[0].content).not.toContain('<note>');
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

    expect(await written(job, { language: 'es' })).toMatchObject({ language: 'es' });
    const content = claude.requests[1].body.messages[0].content;
    expect(content).toContain('<analysis>\n- Kubernetes (required, missing)\n</analysis>');
    expect(content).toContain('Spanish (Mexico)');
  });

  it("saves the user's edits held to the schema, marks the letter as edited, and keeps the evidence", async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    const generated = await written(job);

    const changed = { ...CONTENT, greeting: 'Dear Initech team,', paragraphs: CONTENT.paragraphs.slice(1) };
    const res = await edit(ada, job, changed).expect(200);
    expect(res.body).toMatchObject({ content: changed, evidence: EVIDENCE, note: NOTE, edited: true });
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(new Date(generated.updatedAt as string).getTime());

    // Anything outside the schema is refused, and nothing changes.
    await edit(ada, job, { ...changed, greeting: '' }).expect(400);
    await edit(ada, job, { ...changed, extra: 'field' }).expect(400);
    await edit(ada, job, { ...changed, paragraphs: ['Only one.'] }).expect(400);
    await edit(ada, job, { ...changed, paragraphs: Array.from({ length: 6 }, () => 'A paragraph.') }).expect(400);
    await edit(ada, job, { ...changed, paragraphs: ['x'.repeat(1201), 'A paragraph.'] }).expect(400);
    const badLink = [{ label: 'x', url: 'javascript:alert(1)' }];
    await edit(ada, job, { ...changed, sender: { ...changed.sender, links: badLink } }).expect(400);
    await edit(ada, job, { ...changed, sender: { ...changed.sender, name: '' } }).expect(400);
    expect((await read(ada, job).expect(200)).body.content).toEqual(changed);
  });

  it('replaces an edited letter when it is generated again', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    await written(job);
    await edit(ada, job, { ...CONTENT, closing: 'Edited,' }).expect(200);

    const again = await written(
      job,
      { language: 'en', note: 'A new note.' },
      { content: { ...CONTENT, closing: 'Thank you,' }, evidence: [] },
    );
    expect(again).toMatchObject({
      content: { closing: 'Thank you,' },
      evidence: [],
      note: 'A new note.',
      edited: false,
    });
    expect(await dataSource.getRepository(CoverLetter).countBy({ jobId: job })).toBe(1);
  });

  it('says when the CV or the description changed since', async () => {
    await saveCv(ada, ADA_CV);
    const job = await createJob(ada);
    await written(job);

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
    claude.answer(asModel({ content: CONTENT, evidence: EVIDENCE }));

    expect((await read(ada, job).expect(404)).body.error).toBe('cover_letter_not_found');
    expect((await edit(ada, job, CONTENT).expect(404)).body.error).toBe('cover_letter_not_found');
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

    await generate(ada, job, { language: 'fr' }).expect(400);
    await generate(ada, job, {}).expect(400);
    await generate(ada, job, { language: 'en', note: 'x'.repeat(1001) }).expect(400);
    await generate(ada, job, { language: 'en', extra: 'field' }).expect(400);
    expect(claude.requests).toHaveLength(0);
  });

  describe('when Claude does not give a valid letter', () => {
    let job: string;

    beforeEach(async () => {
      await saveCv(ada, ADA_CV);
      job = await createJob(ada);
      await written(job);
      claude.reset();
    });

    /** The failure answers this error, and the previous letter stays as it was. */
    async function expectFailure(error: string) {
      const res = await generate(ada, job).expect(502);
      expect(res.body.error).toBe(error);
      expect((await read(ada, job).expect(200)).body).toMatchObject({ content: CONTENT, note: NOTE });
    }

    it('says so when the model declines', async () => {
      claude.answer({}, { stopReason: 'refusal' });
      await expectFailure('cover_letter_refused');
    });

    it('saves nothing cut short, or that does not pass the schema', async () => {
      claude.answer(asModel({ content: CONTENT, evidence: EVIDENCE }), { stopReason: 'max_tokens' });
      await expectFailure('cover_letter_invalid');
      claude.answer(asModel({ content: { ...CONTENT, paragraphs: ['Only one.'] }, evidence: EVIDENCE }));
      await expectFailure('cover_letter_invalid');
      const evidence = Array.from({ length: 16 }, () => EVIDENCE[0]);
      claude.answer(asModel({ content: CONTENT, evidence }));
      await expectFailure('cover_letter_invalid');
      // The model writes links as text; the full schema still takes only http and https.
      const badLink = { ...CONTENT.sender, links: [{ label: 'Site', url: 'javascript:alert(1)' }] };
      claude.answer(asModel({ content: { ...CONTENT, sender: badLink }, evidence: [] }));
      await expectFailure('cover_letter_invalid');
      // A null where the model schema wants text does not pass either.
      claude.answer({ content: CONTENT, evidence: EVIDENCE });
      await expectFailure('cover_letter_invalid');
      claude.answer(asModel({ content: CONTENT }));
      await expectFailure('cover_letter_invalid');
    });

    it('says so when the Claude API fails, after the retries', async () => {
      claude.fail(500);
      await expectFailure('cover_letter_failed');
      expect(claude.requests).toHaveLength(3);
    });
  });

  it('deletes the letter with its job, and with the user', async () => {
    await saveCv(ada, ADA_CV);
    const [first, second] = [await createJob(ada), await createJob(ada)];
    await written(first);
    await written(second);

    await http.delete(`/jobs/${first}`).set('Cookie', ada.cookie).expect(204);
    expect(await dataSource.getRepository(CoverLetter).countBy({ jobId: first })).toBe(0);
    expect(await dataSource.getRepository(CoverLetter).countBy({ jobId: second })).toBe(1);
    await dataSource.getRepository(User).delete({ id: ada.id });
    expect(await dataSource.getRepository(CoverLetter).countBy({ userId: ada.id })).toBe(0);
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never writes, shows or changes the letter of another user's job", async () => {
      await saveCv(ada, ADA_CV);
      await saveCv(grace, 'Grace Hopper\nBackend Engineer');
      const adas = await createJob(ada);
      await written(adas);
      claude.reset();
      claude.answer(asModel({ content: CONTENT, evidence: EVIDENCE }));

      await read(grace, adas).expect(404);
      await generate(grace, adas).expect(404);
      await edit(grace, adas, { ...CONTENT, greeting: 'Hijacked,' }).expect(404);
      expect(claude.requests).toHaveLength(0);
      expect((await read(ada, adas).expect(200)).body).toMatchObject({ content: CONTENT, note: NOTE });

      // Grace's own reads her CV, never Ada's, nor Ada's note.
      const graces = await createJob(grace);
      await generate(grace, graces).expect(200);
      const sent = claude.requests[0].body.messages[0].content;
      expect(sent).toContain('Grace Hopper');
      expect(sent).not.toContain('Ada Lovelace');
      expect(sent).not.toContain(NOTE);
    });

    it("keeps the admin out of other users' letters too", async () => {
      await saveCv(ada, ADA_CV);
      const adas = await createJob(ada);
      await written(adas);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      await read(grace, adas).expect(404);
      await edit(grace, adas, CONTENT).expect(404);
    });

    it('needs a session', async () => {
      const job = await createJob(ada);
      await http.get(`/jobs/${job}/cover-letter`).expect(401);
      await http.post(`/jobs/${job}/cover-letter`).send({ language: 'en' }).expect(401);
      await http.patch(`/jobs/${job}/cover-letter`).send({ content: CONTENT }).expect(401);
    });
  });
});
