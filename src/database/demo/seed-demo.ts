import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createInteractionSchema } from '../../contacts/contact-interactions.schemas.js';
import { ContactInteractionsService } from '../../contacts/contact-interactions.service.js';
import { createContactSchema } from '../../contacts/contacts.schemas.js';
import { ContactsService } from '../../contacts/contacts.service.js';
import { saveCvSchema } from '../../cv/cv.schemas.js';
import { CvService } from '../../cv/cv.service.js';
import { createInterviewSchema } from '../../interviews/interviews.schemas.js';
import { InterviewsService } from '../../interviews/interviews.service.js';
import { CriteriaService } from '../../jobs/criteria.service.js';
import { createJobSchema, saveCriteriaSchema } from '../../jobs/jobs.schemas.js';
import { JobsService } from '../../jobs/jobs.service.js';
import { createLearningItemSchema } from '../../learning/learning.schemas.js';
import { LearningService } from '../../learning/learning.service.js';
import { createTaskSchema } from '../../tasks/tasks.schemas.js';
import { TasksService } from '../../tasks/tasks.service.js';
import { AccountsService } from '../../users/accounts.service.js';
import { User } from '../../users/user.entity.js';
import { buildDemoData, DEMO_ACCOUNT, stageTime } from './demo-data.js';

/** Why the seed stopped without touching anything. */
export class DemoSeedRefused extends Error {}

/** What the person running the seed needs to sign in. */
export interface DemoAccountCredentials {
  email: string;
  temporaryPassword: string;
}

/**
 * Creates the demo account and fills it with fictional data (decision 056). An existing demo account is deleted first,
 * with all its data (`ON DELETE CASCADE`), so running it again starts over; no other account is ever touched.
 *
 * Every record goes through the schema of its route and then the service behind it, so the seed follows the same rules
 * as a user typing the data. Dates are set from `today`. The one thing written afterwards is when each job's stages
 * were reached: the services stamp every move with the current time, and the demo's story spans past weeks.
 */
export async function seedDemo(app: INestApplicationContext, today = new Date()): Promise<DemoAccountCredentials> {
  const users = app.get(DataSource).getRepository(User);

  // The first account closes setup and becomes the admin; a demo account must never be that one.
  if (!(await users.existsBy({ role: 'admin' }))) {
    throw new DemoSeedRefused('There is no admin yet. Create the first account in the web app, then run the seed.');
  }
  const existing = await users.findOneBy({ email: DEMO_ACCOUNT.email });
  if (existing && !existing.isDemo) {
    throw new DemoSeedRefused(`${DEMO_ACCOUNT.email} belongs to an account that is not the demo account.`);
  }
  if (existing) {
    await users.delete({ id: existing.id, isDemo: true });
  }

  const { user, temporaryPassword } = await app
    .get(AccountsService, { strict: false })
    .create({ name: DEMO_ACCOUNT.name, email: DEMO_ACCOUNT.email, role: 'user' });
  await users.update({ id: user.id }, { isDemo: true });

  await fill(app, user.id, today);
  return { email: user.email, temporaryPassword };
}

async function fill(app: INestApplicationContext, userId: string, today: Date): Promise<void> {
  const data = buildDemoData(today);
  const get = <T>(type: new (...args: never[]) => T) => app.get(type, { strict: false });
  const jobs = get(JobsService);
  const dataSource = app.get(DataSource);

  await get(CvService).save(userId, saveCvSchema.parse({ content: data.cv }));
  await get(CriteriaService).save(userId, saveCriteriaSchema.parse(data.criteria));

  const jobIds = new Map<string, string>();
  for (const { key, stages, fields } of data.jobs) {
    const [[first], ...rest] = stages;
    const job = await jobs.create(userId, createJobSchema.parse({ ...fields, status: first }));
    for (const [status] of rest) {
      await jobs.changeStatus(userId, job.id, status);
    }
    const times = stages.map(([, daysAgo]) => stageTime(today, daysAgo));
    await backdate(dataSource, job.id, times);
    jobIds.set(key, job.id);
  }
  const jobId = (key: string) => {
    const id = jobIds.get(key);
    if (!id) {
      throw new Error(`Demo data: no job "${key}"`);
    }
    return id;
  };

  const tasks = get(TasksService);
  for (const { fields, job, done } of data.tasks) {
    const task = await tasks.create(userId, createTaskSchema.parse({ ...fields, jobId: job ? jobId(job) : null }));
    if (done) {
      await tasks.update(userId, task.id, { done: true });
    }
  }

  const contacts = get(ContactsService);
  const interactions = get(ContactInteractionsService);
  const contactIds = new Map<string, string>();
  for (const contact of data.contacts) {
    const { id } = await contacts.create(
      userId,
      createContactSchema.parse({ ...contact.fields, jobIds: contact.jobs.map(jobId) }),
    );
    for (const interaction of contact.interactions) {
      await interactions.create(userId, id, createInteractionSchema.parse(interaction));
    }
    contactIds.set(contact.fields.name, id);
  }

  const interviews = get(InterviewsService);
  for (const { job, contacts: names, fields } of data.interviews) {
    const ids = names.map((name) => {
      const id = contactIds.get(name);
      if (!id) {
        throw new Error(`Demo data: no contact "${name}"`);
      }
      return id;
    });
    await interviews.create(userId, jobId(job), createInterviewSchema.parse({ ...fields, contactIds: ids }));
  }

  const learning = get(LearningService);
  for (const item of data.learning) {
    await learning.create(userId, createLearningItemSchema.parse(item));
  }
}

/**
 * Moves a demo job's history to the days it tells, oldest stage first, and its creation and last change with it, so
 * the job list and the job's history agree with Metrics.
 */
async function backdate(dataSource: DataSource, jobId: string, times: Date[]): Promise<void> {
  const changes = (await dataSource.query('SELECT id FROM job_stage_changes WHERE job_id = $1 ORDER BY changed_at', [
    jobId,
  ])) as { id: string }[];
  if (changes.length !== times.length) {
    throw new Error(`Demo data: job ${jobId} has ${changes.length} stage changes, expected ${times.length}`);
  }
  for (const [index, { id }] of changes.entries()) {
    await dataSource.query('UPDATE job_stage_changes SET changed_at = $2 WHERE id = $1', [id, times[index]]);
  }
  await dataSource.query('UPDATE jobs SET created_at = $2, updated_at = $3 WHERE id = $1', [
    jobId,
    times[0],
    times[times.length - 1],
  ]);
}
