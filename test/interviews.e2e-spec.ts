import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import { Interview } from '../src/interviews/interview.entity.js';
import { JobStageChange } from '../src/jobs/job-stage-change.entity.js';
import { Job } from '../src/jobs/job.entity.js';
import { User } from '../src/users/user.entity.js';
import { createTestApp } from './create-test-app.js';
import { createTwoUsers, type SignedInUser } from './two-users.js';

interface InterviewBody {
  id: string;
  jobId: string;
  startsAt: string;
  durationMinutes: number | null;
  kind: string;
  format: string;
  location: string | null;
  notes: string | null;
  debrief: string | null;
  contacts: { id: string; name: string }[];
}

/** The fewest fields an interview needs. */
const technical = { startsAt: '2026-12-10T10:00:00-06:00', kind: 'technical', format: 'video' };

describe('Interviews (e2e)', () => {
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

  async function createJob(user: SignedInUser, company = 'Acme Robotics', status?: string): Promise<{ id: string }> {
    const res = await http
      .post('/jobs')
      .set('Cookie', user.cookie)
      .send({ company, title: 'Senior Fullstack Engineer', status })
      .expect(201);
    return res.body as { id: string };
  }

  /** The job's stage and its history, oldest move first. */
  async function stages(jobId: string) {
    const job = await dataSource.getRepository(Job).findOneByOrFail({ id: jobId });
    const history = await dataSource
      .getRepository(JobStageChange)
      .find({ where: { jobId }, order: { changedAt: 'ASC', id: 'ASC' } });
    return { status: job.status, history: history.map((change) => [change.fromStatus, change.toStatus]) };
  }

  async function createContact(user: SignedInUser, name: string, jobIds: string[] = []): Promise<{ id: string }> {
    const res = await http.post('/contacts').set('Cookie', user.cookie).send({ name, jobIds }).expect(201);
    return res.body as { id: string };
  }

  const schedule = (user: SignedInUser, jobId: string, fields: Record<string, unknown>) =>
    http.post(`/jobs/${jobId}/interviews`).set('Cookie', user.cookie).send(fields);

  async function scheduled(user: SignedInUser, jobId: string, fields: Record<string, unknown>): Promise<InterviewBody> {
    return (await schedule(user, jobId, fields).expect(201)).body as InterviewBody;
  }

  const list = (user: SignedInUser, jobId: string) => http.get(`/jobs/${jobId}/interviews`).set('Cookie', user.cookie);

  const update = (user: SignedInUser, id: string, changes: Record<string, unknown>) =>
    http.patch(`/interviews/${id}`).set('Cookie', user.cookie).send(changes);

  describe('schedule and read', () => {
    it('schedules an interview with only what the user wrote, at its moment in time', async () => {
      const job = await createJob(ada);
      const interview = await scheduled(ada, job.id, { ...technical, location: '', notes: ' Bring questions ' });

      expect(interview).toMatchObject({
        jobId: job.id,
        // The same moment, answered in UTC: the browser shows it in its own time zone (decision 078).
        startsAt: '2026-12-10T16:00:00.000Z',
        durationMinutes: null,
        kind: 'technical',
        format: 'video',
        location: null,
        notes: 'Bring questions',
        debrief: null,
        contacts: [],
      });
      expect(interview).not.toHaveProperty('userId');
      expect((await list(ada, job.id).expect(200)).body).toEqual([interview]);
    });

    it("sets the interviewers from the job's contacts, by name (decision 081)", async () => {
      const job = await createJob(ada);
      const lin = await createContact(ada, 'Mei Lin', [job.id]);
      const brook = await createContact(ada, 'Sam Brook', [job.id]);

      const interview = await scheduled(ada, job.id, {
        ...technical,
        durationMinutes: 45,
        location: 'https://meet.example.com/abc',
        contactIds: [brook.id, lin.id, brook.id],
      });
      expect(interview).toMatchObject({ durationMinutes: 45, location: 'https://meet.example.com/abc' });
      expect(interview.contacts).toEqual([
        { id: lin.id, name: 'Mei Lin' },
        { id: brook.id, name: 'Sam Brook' },
      ]);
    });

    it('rejects invalid fields', async () => {
      const job = await createJob(ada);
      const send = (fields: Record<string, unknown>) => schedule(ada, job.id, fields).expect(400);
      await send({ kind: 'technical', format: 'video' });
      // A moment needs its offset: a bare local time could be any time zone's.
      await send({ ...technical, startsAt: '2026-12-10T10:00:00' });
      await send({ ...technical, startsAt: '2026-12-10' });
      await send({ ...technical, kind: 'lunch' });
      await send({ ...technical, format: 'carrier_pigeon' });
      await send({ ...technical, durationMinutes: 10 });
      await send({ ...technical, durationMinutes: 481 });
      await send({ ...technical, durationMinutes: 30.5 });
      await send({ ...technical, location: 'x'.repeat(501) });
      await send({ ...technical, notes: 'x'.repeat(4_001) });
      await send({ ...technical, contactIds: ['not-a-uuid'] });
      await send({ ...technical, contactIds: Array.from({ length: 21 }, () => randomUUID()) });
      await send({ ...technical, userId: grace.id });
      await update(ada, (await scheduled(ada, job.id, technical)).id, {}).expect(400);
    });

    it('answers 404 for a job that does not exist', async () => {
      const missing = randomUUID();
      await schedule(ada, missing, technical).expect(404);
      await list(ada, missing).expect(404);
    });
  });

  describe('list', () => {
    it("lists one job's interviews, the soonest first", async () => {
      const job = await createJob(ada);
      const other = await createJob(ada, 'Globex');
      const final = await scheduled(ada, job.id, { ...technical, startsAt: '2026-12-20T09:00:00Z', kind: 'final' });
      const screening = await scheduled(ada, job.id, { ...technical, startsAt: '2026-12-01T09:00:00Z' });
      await scheduled(ada, other.id, technical);

      const { body } = await list(ada, job.id).expect(200);
      expect((body as InterviewBody[]).map((interview) => interview.id)).toEqual([screening.id, final.id]);
    });
  });

  describe('moving the stage (decision 080)', () => {
    it.each(['to_review', 'to_apply', 'applied'])(
      'moves a job in %s to interviewing, recorded in its history',
      async (status) => {
        const job = await createJob(ada, 'Acme Robotics', status);
        await scheduled(ada, job.id, { ...technical, moveToInterviewing: true });
        expect(await stages(job.id)).toEqual({
          status: 'interviewing',
          history: [
            [null, status],
            [status, 'interviewing'],
          ],
        });
      },
    );

    it.each(['interviewing', 'offer', 'accepted', 'rejected', 'discarded'])(
      'leaves a job in %s where it is',
      async (status) => {
        const job = await createJob(ada, 'Acme Robotics', status);
        await scheduled(ada, job.id, { ...technical, moveToInterviewing: true });
        expect(await stages(job.id)).toEqual({ status, history: [[null, status]] });
      },
    );

    it('moves nothing without the flag, nor when the interview is refused', async () => {
      const job = await createJob(ada, 'Acme Robotics', 'applied');
      await scheduled(ada, job.id, technical);
      await scheduled(ada, job.id, { ...technical, moveToInterviewing: false });
      await schedule(ada, job.id, { ...technical, moveToInterviewing: true, contactIds: [randomUUID()] }).expect(400);
      expect(await stages(job.id)).toEqual({ status: 'applied', history: [[null, 'applied']] });
    });

    it('takes the flag only when scheduling, and only as a boolean', async () => {
      const job = await createJob(ada, 'Acme Robotics', 'applied');
      await schedule(ada, job.id, { ...technical, moveToInterviewing: 'yes' }).expect(400);
      const interview = await scheduled(ada, job.id, technical);
      await update(ada, interview.id, { moveToInterviewing: true }).expect(400);
      expect((await stages(job.id)).status).toBe('applied');
    });
  });

  describe('contacts (decision 081)', () => {
    it("refuses a contact that is missing, not linked to the job, or another user's, all alike, and saves nothing", async () => {
      const job = await createJob(ada);
      const unlinked = await createContact(ada, 'Mei Lin');
      // Linked to another of Ada's jobs, not this one.
      const elsewhere = await createContact(ada, 'Ravi Patel', [(await createJob(ada, 'Globex')).id]);
      const gracesJob = await createJob(grace);
      const gracesContact = await createContact(grace, 'Sam Brook', [gracesJob.id]);

      const missing = await schedule(ada, job.id, { ...technical, contactIds: [randomUUID()] }).expect(400);
      expect(missing.body).toMatchObject({ error: 'contact_not_linked' });
      for (const contact of [unlinked, elsewhere, gracesContact]) {
        const refused = await schedule(ada, job.id, { ...technical, contactIds: [contact.id] }).expect(400);
        expect(refused.body).toEqual(missing.body);
      }
      expect((await list(ada, job.id).expect(200)).body).toEqual([]);

      const interview = await scheduled(ada, job.id, technical);
      for (const contact of [unlinked, elsewhere]) {
        const changed = await update(ada, interview.id, { contactIds: [contact.id] }).expect(400);
        expect(changed.body).toEqual(missing.body);
      }
    });

    it('keeps a contact unlinked from the job on its interviews, but sets it on no new one', async () => {
      const job = await createJob(ada);
      const lin = await createContact(ada, 'Mei Lin', [job.id]);
      const brook = await createContact(ada, 'Sam Brook', [job.id]);
      const interview = await scheduled(ada, job.id, { ...technical, contactIds: [lin.id] });

      await http.delete(`/contacts/${lin.id}/jobs/${job.id}`).set('Cookie', ada.cookie).expect(204);
      expect((await list(ada, job.id).expect(200)).body[0].contacts).toEqual([{ id: lin.id, name: 'Mei Lin' }]);

      // Editing the interview may keep her, as the web app sends the whole list back.
      const kept = await update(ada, interview.id, { contactIds: [lin.id, brook.id] }).expect(200);
      expect((kept.body as InterviewBody).contacts.map((contact) => contact.name)).toEqual(['Mei Lin', 'Sam Brook']);

      await schedule(ada, job.id, { ...technical, contactIds: [lin.id] }).expect(400);
    });

    it('removes a deleted contact from its interviews', async () => {
      const job = await createJob(ada);
      const lin = await createContact(ada, 'Mei Lin', [job.id]);
      const interview = await scheduled(ada, job.id, { ...technical, contactIds: [lin.id] });

      await http.delete(`/contacts/${lin.id}`).set('Cookie', ada.cookie).expect(204);
      expect((await list(ada, job.id).expect(200)).body).toEqual([
        expect.objectContaining({ id: interview.id, contacts: [] }),
      ]);
    });
  });

  describe('update and delete', () => {
    it('updates fields, clears them, writes the debrief and replaces the contacts', async () => {
      const job = await createJob(ada);
      const lin = await createContact(ada, 'Mei Lin', [job.id]);
      const interview = await scheduled(ada, job.id, {
        ...technical,
        durationMinutes: 60,
        notes: 'System design',
        contactIds: [lin.id],
      });

      const moved = await update(ada, interview.id, {
        startsAt: '2026-12-11T15:30:00Z',
        format: 'in_person',
        location: 'Av. Reforma 222, CDMX',
        durationMinutes: null,
        notes: '',
      }).expect(200);
      expect(moved.body).toMatchObject({
        startsAt: '2026-12-11T15:30:00.000Z',
        format: 'in_person',
        location: 'Av. Reforma 222, CDMX',
        durationMinutes: null,
        notes: null,
        // Untouched: the contacts change only when the list is sent.
        contacts: [{ id: lin.id, name: 'Mei Lin' }],
      });

      const after = await update(ada, interview.id, { debrief: 'Asked about caching. Review Redis.', contactIds: [] });
      expect(after.status).toBe(200);
      expect(after.body).toMatchObject({
        debrief: 'Asked about caching. Review Redis.',
        contacts: [],
        kind: 'technical',
      });
      expect((await list(ada, job.id).expect(200)).body).toEqual([after.body]);
    });

    it('deletes an interview', async () => {
      const job = await createJob(ada);
      const interview = await scheduled(ada, job.id, technical);

      await http.delete(`/interviews/${interview.id}`).set('Cookie', ada.cookie).expect(204);
      await http.delete(`/interviews/${interview.id}`).set('Cookie', ada.cookie).expect(404);
      await update(ada, interview.id, { notes: 'Gone' }).expect(404);
      expect((await list(ada, job.id).expect(200)).body).toEqual([]);
    });

    it('deletes the interviews of a deleted job (decision 078)', async () => {
      const job = await createJob(ada);
      const lin = await createContact(ada, 'Mei Lin', [job.id]);
      await scheduled(ada, job.id, { ...technical, contactIds: [lin.id] });

      await http.delete(`/jobs/${job.id}`).set('Cookie', ada.cookie).expect(204);
      expect(await dataSource.getRepository(Interview).countBy({ userId: ada.id })).toBe(0);
      // The contact stays: only the interview went.
      await http.get(`/contacts/${lin.id}`).set('Cookie', ada.cookie).expect(200);
    });
  });

  describe('isolation (CLAUDE.md, hard rules)', () => {
    it("never lets one user list, schedule on, change or delete another user's interviews", async () => {
      const job = await createJob(ada);
      const interview = await scheduled(ada, job.id, { ...technical, notes: 'System design' });

      // 404, not 403: Grace cannot even tell the job or the interview exists.
      await list(grace, job.id).expect(404);
      await schedule(grace, job.id, technical).expect(404);
      await update(grace, interview.id, { notes: 'Hijacked' }).expect(404);
      await update(grace, interview.id, { debrief: 'Hijacked' }).expect(404);
      await http.delete(`/interviews/${interview.id}`).set('Cookie', grace.cookie).expect(404);

      expect((await list(ada, job.id).expect(200)).body).toEqual([interview]);
    });

    it("never lets an interview point to another user's contact, nor tells that it exists", async () => {
      const adasJob = await createJob(ada);
      const adasContact = await createContact(ada, 'Mei Lin', [adasJob.id]);
      const gracesJob = await createJob(grace);

      const missing = await schedule(grace, gracesJob.id, { ...technical, contactIds: [randomUUID()] }).expect(400);
      const foreign = await schedule(grace, gracesJob.id, { ...technical, contactIds: [adasContact.id] }).expect(400);
      expect(foreign.body).toEqual(missing.body);

      const gracesInterview = await scheduled(grace, gracesJob.id, technical);
      const changed = await update(grace, gracesInterview.id, { contactIds: [adasContact.id] }).expect(400);
      expect(changed.body).toEqual(missing.body);
    });

    it("keeps the admin out of other users' interviews too", async () => {
      const job = await createJob(ada);
      const interview = await scheduled(ada, job.id, technical);
      await dataSource.getRepository(User).update({ id: grace.id }, { role: 'admin' });

      await list(grace, job.id).expect(404);
      await update(grace, interview.id, { notes: 'Admin' }).expect(404);
      await http.delete(`/interviews/${interview.id}`).set('Cookie', grace.cookie).expect(404);
    });
  });
});
