import type { z } from 'zod';
import type { createInteractionSchema } from '../../contacts/contact-interactions.schemas.js';
import type { createContactSchema } from '../../contacts/contacts.schemas.js';
import type { createInterviewSchema } from '../../interviews/interviews.schemas.js';
import type { JobStatus } from '../../jobs/job.enums.js';
import type { createJobSchema, saveCriteriaSchema } from '../../jobs/jobs.schemas.js';
import type { createLearningItemSchema } from '../../learning/learning.schemas.js';
import type { createTaskSchema } from '../../tasks/tasks.schemas.js';

/*
 * The demo account's data (decision 056). Everything here is fictional: the person, the companies, the people and the
 * postings. Real data never goes into the repository (CLAUDE.md, privacy). Domains are reserved ones (RFC 2606).
 */

/** The demo account. `.example` is reserved, so the address can never belong to anyone. */
export const DEMO_ACCOUNT = { name: 'Demo', email: 'demo@kairo.example' } as const;

/** A stage of a job's history, and how many days before today the job reached it. */
export type DemoStage = [status: JobStatus, daysAgo: number];

/**
 * A job, keyed so tasks and contacts can point at it. Created in its first stage, then moved through the rest, each
 * on its own day, so Metrics has weeks to show (v0.9).
 */
export interface DemoJob {
  key: string;
  stages: [DemoStage, ...DemoStage[]];
  fields: Omit<z.input<typeof createJobSchema>, 'status'>;
}

export interface DemoTask {
  fields: Omit<z.input<typeof createTaskSchema>, 'jobId'>;
  job?: string;
  done?: boolean;
}

export interface DemoContact {
  fields: Omit<z.input<typeof createContactSchema>, 'jobIds'>;
  jobs: string[];
  interactions: z.input<typeof createInteractionSchema>[];
}

/** An interview of a job, with its contacts by name: each one a contact of that job (decision 081). */
export interface DemoInterview {
  job: string;
  contacts: string[];
  fields: Omit<z.input<typeof createInterviewSchema>, 'contactIds' | 'moveToInterviewing'>;
}

export interface DemoData {
  cv: string;
  criteria: z.input<typeof saveCriteriaSchema>;
  jobs: DemoJob[];
  tasks: DemoTask[];
  contacts: DemoContact[];
  interviews: DemoInterview[];
  learning: z.input<typeof createLearningItemSchema>[];
}

/** A calendar day `offset` days from `today`, as YYYY-MM-DD in the machine's time zone. */
export function relativeDay(today: Date, offset: number): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A moment `offset` calendar days from today, at `hour`:`minute` in the machine's time zone, as ISO 8601. */
export function relativeMoment(today: Date, offset: number, hour: number, minute = 0): string {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, hour, minute).toISOString();
}

/** When a stage was reached: 10:00 in the machine's time zone, `daysAgo` calendar days before today. */
export function stageTime(today: Date, daysAgo: number): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, 10);
}

const CV = `Alex Rivera
Fullstack Engineer · Guadalajara, Mexico · alex.rivera@mail.example · github.example/alexrivera

Summary
Fullstack engineer with six years building web products in TypeScript, from the database to the UI.

Experience
Senior Software Engineer, Northwind Traders (remote), Mar 2023 - present
- Led the rewrite of the order tracking dashboard in React and Next.js; page loads went from 4 s to 1.2 s.
- Designed a NestJS API for warehouse partners, used by 40 companies, with PostgreSQL and end-to-end tests.
- Mentored three junior engineers through code reviews and pair programming.

Software Engineer, Contoso, Guadalajara, Jan 2020 - Feb 2023
- Built the customer portal in React and Node.js, serving 15,000 monthly users.
- Moved background jobs from cron scripts to a queue with retries; failed jobs dropped by 80%.

Junior Developer, Vandelay Industries, Guadalajara, Jun 2018 - Dec 2019
- Maintained internal tools in JavaScript and PHP, and wrote the first automated tests of the team.

Education
B.S. in Computer Engineering, Universidad del Ejemplo, Guadalajara, 2014 - 2018

Skills
Languages: TypeScript, JavaScript, SQL, PHP
Frameworks: React, Next.js, NestJS, Node.js
Tools: PostgreSQL, Docker, GitHub Actions, Vitest, Playwright
Spoken: Spanish (native), English (professional)`;

/** Everything the demo account holds, with its dates set from `today`. */
export function buildDemoData(today: Date): DemoData {
  const day = (offset: number) => relativeDay(today, offset);
  const at = (offset: number, hour: number, minute = 0) => relativeMoment(today, offset, hour, minute);
  return {
    cv: CV,
    criteria: { minSalary: 70_000, currency: 'MXN', period: 'month', remoteOnly: true, contractTypes: [] },
    jobs: [
      {
        key: 'acme',
        stages: [
          ['to_review', 24],
          ['to_apply', 22],
          ['applied', 19],
          ['interviewing', 6],
        ],
        fields: {
          company: 'Acme Robotics',
          title: 'Senior Fullstack Engineer',
          url: 'https://jobs.example/acme-robotics/senior-fullstack-engineer',
          source: 'company_site',
          workMode: 'remote',
          location: 'Remote, Latin America',
          timeZoneNotes: 'Overlap with US Central time, 10:00 to 15:00',
          contractType: 'employee',
          salaryMin: 85_000,
          salaryMax: 100_000,
          salaryCurrency: 'MXN',
          salaryPeriod: 'month',
          description: `Acme Robotics builds the software that runs fleets of warehouse robots.

What you will do
- Build features end to end in TypeScript: NestJS services and React screens.
- Own the fleet dashboard used by operators in 12 countries.
- Review code and help shape the team's testing practices.

What we look for
- 5+ years building web applications with TypeScript.
- Experience with NestJS or a similar Node.js framework, and with PostgreSQL.
- React, including state management and performance work.
- Clear written English.

Nice to have
- Experience with real-time data (WebSockets).
- Docker and CI pipelines.`,
          notes: 'The team lead wrote the post about their testing culture. Ask about on-call.',
          nextFollowUpOn: day(0),
          nextFollowUpNote: 'Confirm the time of the technical interview',
        },
      },
      {
        key: 'globex',
        stages: [
          ['to_review', 9],
          ['to_apply', 7],
          ['applied', 5],
        ],
        fields: {
          company: 'Globex',
          title: 'Backend Engineer, Payments',
          url: 'https://jobs.example/globex/backend-engineer-payments',
          source: 'job_board',
          workMode: 'remote',
          location: 'Remote, Mexico',
          contractType: 'contractor',
          salaryMin: 4_500,
          salaryMax: 5_500,
          salaryCurrency: 'USD',
          salaryPeriod: 'month',
          description: `Globex processes payments for online stores across Latin America.

Responsibilities
- Design and build payment APIs in Node.js and TypeScript.
- Keep money movements correct: idempotency, reconciliation and audits.

Requirements
- 4+ years of backend development with Node.js.
- Strong SQL and PostgreSQL.
- Experience with message queues.`,
          nextFollowUpOn: day(-2),
          nextFollowUpNote: 'Ask the recruiter whether they reviewed the application',
        },
      },
      {
        key: 'initech',
        stages: [
          ['to_review', 8],
          ['to_apply', 4],
        ],
        fields: {
          company: 'Initech',
          title: 'Frontend Engineer (React)',
          url: 'https://jobs.example/initech/frontend-engineer-react',
          source: 'referral',
          workMode: 'hybrid',
          location: 'Guadalajara, Jalisco',
          contractType: 'employee',
          salaryMin: 60_000,
          salaryMax: 75_000,
          salaryCurrency: 'MXN',
          salaryPeriod: 'month',
          description: `Initech is looking for a frontend engineer to work on its reporting product.

You will
- Build complex React screens with charts and large tables.
- Work with designers on an accessible component library.

You have
- 3+ years with React and TypeScript.
- Care for accessibility and performance.`,
          nextFollowUpOn: day(3),
          nextFollowUpNote: 'Send the application before the referral bonus window closes',
        },
      },
      {
        key: 'hooli',
        stages: [['to_review', 2]],
        fields: {
          company: 'Hooli',
          title: 'Staff Software Engineer, Platform',
          url: 'https://jobs.example/hooli/staff-software-engineer-platform',
          source: 'linkedin',
          workMode: 'onsite',
          location: 'Mexico City',
          contractType: 'employee',
          description: `Hooli's platform team runs the internal developer platform.

Requirements
- 8+ years of software engineering.
- Kubernetes and infrastructure as code.
- Go or Java.`,
        },
      },
      {
        key: 'contoso',
        stages: [
          ['to_review', 52],
          ['to_apply', 50],
          ['applied', 47],
          ['interviewing', 33],
          ['offer', 3],
        ],
        fields: {
          company: 'Contoso Health',
          title: 'Fullstack Developer',
          url: 'https://jobs.example/contoso-health/fullstack-developer',
          source: 'recruiter',
          workMode: 'remote',
          location: 'Remote',
          contractType: 'employee',
          salaryMin: 80_000,
          salaryMax: 80_000,
          salaryCurrency: 'MXN',
          salaryPeriod: 'month',
          description: `Contoso Health builds scheduling software for clinics.

Requirements
- Next.js and React.
- Node.js and PostgreSQL.
- Experience with healthcare data is a plus.`,
          notes: 'Offer received. Benefits include a learning budget.',
          nextFollowUpOn: day(1),
          nextFollowUpNote: 'Answer the offer, after comparing it with Acme',
        },
      },
      {
        key: 'pied-piper',
        stages: [
          ['to_review', 40],
          ['to_apply', 38],
          ['applied', 36],
          ['rejected', 29],
        ],
        fields: {
          company: 'Pied Piper',
          title: 'Senior Node.js Engineer',
          url: 'https://jobs.example/pied-piper/senior-nodejs-engineer',
          source: 'job_board',
          workMode: 'remote',
          location: 'Remote',
          contractType: 'contractor',
          description: 'Compression startup looking for a senior Node.js engineer for its storage API.',
          notes: 'Rejected after the first call: they needed someone in a US time zone.',
        },
      },
      {
        key: 'vandelay',
        stages: [
          ['to_review', 30],
          ['discarded', 29],
        ],
        fields: {
          company: 'Vandelay Industries',
          title: 'PHP Developer',
          source: 'other',
          workMode: 'onsite',
          location: 'Monterrey, Nuevo León',
          description: 'Maintenance of a legacy PHP import and export system.',
          notes: 'Discarded: on-site in another city, and a stack I want to move away from.',
        },
      },
      {
        key: 'umbrella',
        stages: [['to_review', 11]],
        fields: {
          company: 'Umbrella Labs',
          title: 'Software Engineer, Developer Tools',
          url: 'https://jobs.example/umbrella-labs/software-engineer-developer-tools',
          source: 'company_site',
          workMode: 'remote',
          location: 'Remote, Americas',
          description: `Umbrella Labs makes testing tools for web teams.

Requirements
- TypeScript and Node.js.
- Experience with Playwright or another browser automation tool.
- Open source contributions are a plus.`,
          nextFollowUpOn: day(12),
          nextFollowUpNote: 'Check whether the role is still open',
        },
      },
      // Older applications, so the history spans the weeks Metrics shows.
      {
        key: 'fabrikam',
        stages: [
          ['to_review', 79],
          ['applied', 77],
          ['rejected', 63],
        ],
        fields: {
          company: 'Fabrikam',
          title: 'Fullstack Developer',
          url: 'https://jobs.example/fabrikam/fullstack-developer',
          source: 'linkedin',
          workMode: 'remote',
          location: 'Remote, Mexico',
          description: 'Fullstack role on the booking platform of a travel company: React, Node.js and PostgreSQL.',
          notes: 'Rejected by email, no interview.',
        },
      },
      {
        key: 'tailspin',
        stages: [
          ['to_review', 72],
          ['applied', 70],
        ],
        fields: {
          company: 'Tailspin Toys',
          title: 'Frontend Engineer',
          url: 'https://jobs.example/tailspin-toys/frontend-engineer',
          source: 'linkedin',
          workMode: 'hybrid',
          location: 'Guadalajara, Jalisco',
          description: 'Frontend engineer for an online toy store, working in Next.js and TypeScript.',
          notes: 'No answer.',
        },
      },
      {
        key: 'adventure-works',
        stages: [
          ['to_review', 63],
          ['applied', 61],
          ['interviewing', 50],
          ['rejected', 42],
        ],
        fields: {
          company: 'Adventure Works',
          title: 'Senior Backend Engineer',
          url: 'https://jobs.example/adventure-works/senior-backend-engineer',
          source: 'job_board',
          workMode: 'remote',
          location: 'Remote, Latin America',
          description: 'Backend engineer for the inventory services of an outdoor gear retailer, in Node.js.',
          notes: 'Two interviews; they chose someone with more Kubernetes experience.',
        },
      },
      {
        key: 'wide-world',
        stages: [
          ['to_review', 57],
          ['applied', 56],
        ],
        fields: {
          company: 'Wide World Importers',
          title: 'Software Engineer',
          url: 'https://jobs.example/wide-world-importers/software-engineer',
          source: 'company_site',
          workMode: 'remote',
          location: 'Remote, Americas',
          description: 'Software engineer for the shipment tracking tools of an import company.',
          notes: 'No answer.',
        },
      },
      {
        key: 'litware',
        stages: [
          ['to_review', 27],
          ['applied', 26],
          ['rejected', 15],
        ],
        fields: {
          company: 'Litware',
          title: 'Node.js Engineer',
          url: 'https://jobs.example/litware/nodejs-engineer',
          source: 'linkedin',
          workMode: 'remote',
          location: 'Remote',
          description: 'Node.js engineer for the reporting API of a business software company.',
          notes: 'Rejected after the take-home exercise.',
        },
      },
    ],
    tasks: [
      { fields: { title: 'Prepare system design examples for the interview', dueOn: day(0) }, job: 'acme' },
      { fields: { title: 'Update the CV with the dashboard rewrite figures', dueOn: day(-1) } },
      { fields: { title: 'Compare the Contoso offer with the salary goal', dueOn: day(1) }, job: 'contoso' },
      { fields: { title: 'Write a short cover note for Initech', dueOn: day(2) }, job: 'initech' },
      { fields: { title: 'Practice a payments idempotency question', dueOn: day(5) }, job: 'globex' },
      { fields: { title: 'Clean up the portfolio README' } },
      { fields: { title: 'Read the Acme engineering blog post on testing' }, job: 'acme', done: true },
      { fields: { title: 'Send the Globex application', dueOn: day(-4) }, job: 'globex', done: true },
    ],
    contacts: [
      {
        fields: {
          name: 'Mariana Ortiz',
          company: 'Acme Robotics',
          role: 'Technical Recruiter',
          kind: 'recruiter',
          email: 'mariana.ortiz@acme-robotics.example',
          notes: 'Very responsive. Prefers email.',
          nextFollowUpOn: day(0),
          nextFollowUpNote: 'Thank her for the first call',
        },
        jobs: ['acme'],
        interactions: [
          { occurredOn: day(-9), channel: 'email', note: 'She reached out about the senior fullstack role.' },
          { occurredOn: day(-6), channel: 'call', note: 'First call: team, salary range and process. Four stages.' },
        ],
      },
      {
        fields: {
          name: 'Diego Ramírez',
          company: 'Acme Robotics',
          role: 'Engineering Manager',
          kind: 'hiring_manager',
          notes: 'Leads the fleet dashboard team.',
        },
        jobs: ['acme'],
        interactions: [{ occurredOn: day(-3), channel: 'meeting', note: 'Culture interview. Asked about mentoring.' }],
      },
      {
        fields: {
          name: 'Lucía Fernández',
          company: 'Initech',
          role: 'Senior Frontend Engineer',
          kind: 'referral',
          email: 'lucia.fernandez@initech.example',
          notes: 'Former teammate at Contoso. Offered to refer me.',
          nextFollowUpOn: day(-1),
          nextFollowUpNote: 'Send her the CV for the referral',
        },
        jobs: ['initech'],
        interactions: [
          { occurredOn: day(-5), channel: 'other', note: 'Coffee: she told me about the reporting team.' },
        ],
      },
      {
        fields: {
          name: 'Tomás Herrera',
          company: 'Talent Bridge',
          role: 'Recruiter',
          kind: 'recruiter',
          email: 'tomas.herrera@talentbridge.example',
          nextFollowUpOn: day(4),
          nextFollowUpNote: 'Ask for feedback on the Contoso process',
        },
        jobs: ['contoso', 'globex'],
        interactions: [
          { occurredOn: day(-14), channel: 'email', note: 'Introduced the Contoso Health role.' },
          { occurredOn: day(-2), channel: 'call', note: 'Shared the offer details from Contoso.' },
        ],
      },
    ],
    interviews: [
      {
        job: 'acme',
        contacts: ['Mariana Ortiz'],
        fields: {
          startsAt: at(-6, 11),
          durationMinutes: 30,
          kind: 'screening',
          format: 'phone',
          debrief: 'Team, salary range and a four-stage process. She liked the warehouse partners API.',
        },
      },
      {
        job: 'acme',
        contacts: ['Diego Ramírez'],
        fields: {
          startsAt: at(-3, 16),
          durationMinutes: 45,
          kind: 'behavioral',
          format: 'video',
          location: 'https://meet.example/acme-culture',
          debrief: 'Asked about mentoring and a conflict in a code review. Prepare a shorter story for the conflict.',
        },
      },
      {
        job: 'acme',
        contacts: ['Diego Ramírez'],
        fields: {
          startsAt: at(1, 12),
          durationMinutes: 90,
          kind: 'technical',
          format: 'video',
          location: 'https://meet.example/acme-system-design',
          notes: 'System design: a live map of the robot fleet. Talk about WebSockets and back-pressure.',
        },
      },
      {
        job: 'acme',
        contacts: ['Mariana Ortiz', 'Diego Ramírez'],
        fields: { startsAt: at(6, 10, 30), durationMinutes: 45, kind: 'final', format: 'video' },
      },
    ],
    learning: [
      {
        title: 'Designing Data-Intensive Applications',
        kind: 'book',
        notes: 'Chapters on replication and transactions, for the system design interview.',
        skills: ['System design', 'PostgreSQL'],
        status: 'in_progress',
        isFocus: true,
      },
      {
        title: 'Advanced NestJS testing',
        kind: 'course',
        url: 'https://learn.example/advanced-nestjs-testing',
        skills: ['NestJS', 'Testing'],
        status: 'in_progress',
      },
      {
        title: 'Idempotency keys in payment APIs',
        kind: 'article',
        url: 'https://blog.example/idempotency-keys',
        skills: ['Payments', 'API design'],
        status: 'to_start',
      },
      {
        title: 'React performance profiling',
        kind: 'video',
        url: 'https://video.example/react-performance-profiling',
        skills: ['React'],
        status: 'done',
      },
      {
        title: 'A realtime fleet map with WebSockets',
        kind: 'project',
        notes: 'A small side project to show realtime work for Acme.',
        skills: ['WebSockets', 'React', 'NestJS'],
        status: 'to_start',
      },
      {
        title: 'Kubernetes basics',
        kind: 'course',
        skills: ['Kubernetes'],
        status: 'dropped',
      },
    ],
  };
}
