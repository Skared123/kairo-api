import { parseBoard } from './parse-board.js';

// Fictional postings, shaped as each provider answered in December 2026.
const greenhouse = {
  jobs: [
    {
      id: 4001,
      title: '  Senior Software Engineer  ',
      absolute_url: 'https://job-boards.greenhouse.io/acmerobotics/jobs/4001?gh_jid=4001',
      location: { name: 'Remote - Mexico' },
      content: '&lt;p&gt;Build robots with &lt;strong&gt;TypeScript&lt;/strong&gt;.&lt;/p&gt;',
      departments: [{ id: 1, name: 'Engineering', parent_id: null, child_ids: [] }],
      first_published: '2026-11-20T10:00:00-05:00',
      updated_at: '2026-11-30T10:00:00-05:00',
      internal_job_id: 77,
    },
    { id: 4002, title: 'Office Manager', absolute_url: null, location: { name: 'Guadalajara' }, content: null },
    { title: 'No id: skipped' },
  ],
  meta: { total: 3 },
};

const lever = [
  {
    id: 'a1b2c3',
    text: 'Backend Engineer',
    hostedUrl: 'https://jobs.lever.co/globex/a1b2c3',
    categories: { location: 'Remote, LATAM', team: 'Payments', department: 'Engineering', commitment: 'Full Time' },
    workplaceType: 'remote',
    descriptionPlain: 'Globex moves money.\n \n\n\nWe are remote.',
    lists: [{ text: 'Requirements:', content: '<li>Node.js</li><li>PostgreSQL</li>' }],
    additionalPlain: 'Apply today.',
    createdAt: 1_796_000_000_000,
    salaryRange: { min: 1, max: 2, currency: 'USD', interval: 'per-year-salary' },
  },
  {
    id: 'd4e5',
    text: 'Designer',
    categories: { location: 'Monterrey', department: 'Design' },
    workplaceType: 'hybrid',
  },
  { id: 'f6', text: 'Data Engineer', workplaceType: 'unspecified', hostedUrl: 'http://jobs.lever.co/globex/f6' },
];

const ashby = {
  apiVersion: '1',
  jobs: [
    {
      id: 'uuid-1',
      title: 'Fullstack Engineer',
      jobUrl: 'https://jobs.ashbyhq.com/initech/uuid-1',
      location: 'Remote - Americas',
      department: 'Engineering',
      team: 'Reporting',
      isListed: true,
      isRemote: true,
      workplaceType: 'Remote',
      descriptionPlain: 'Initech builds reports.',
      publishedAt: '2026-11-28T16:00:00.000+00:00',
    },
    { title: 'Hidden role', id: 'uuid-2', isListed: false, workplaceType: 'Remote' },
    { title: 'No id, only a URL', jobUrl: 'https://jobs.ashbyhq.com/initech/uuid-3', workplaceType: 'OnSite' },
  ],
};

describe('parseBoard', () => {
  it('reads Greenhouse: the location says remote, the description from its escaped HTML', () => {
    expect(parseBoard('greenhouse', greenhouse)).toEqual([
      {
        externalId: '4001',
        title: 'Senior Software Engineer',
        url: 'https://job-boards.greenhouse.io/acmerobotics/jobs/4001?gh_jid=4001',
        location: 'Remote - Mexico',
        remote: true,
        team: 'Engineering',
        description: 'Build robots with TypeScript.',
        publishedAt: new Date('2026-11-20T15:00:00.000Z'),
      },
      {
        externalId: '4002',
        title: 'Office Manager',
        url: null,
        location: 'Guadalajara',
        remote: null,
        team: null,
        description: null,
        publishedAt: null,
      },
    ]);
  });

  it('reads Lever: the workplace type, the team, and the description with its lists', () => {
    const [backend, designer, data] = parseBoard('lever', lever)!;
    expect(backend).toEqual({
      externalId: 'a1b2c3',
      title: 'Backend Engineer',
      url: 'https://jobs.lever.co/globex/a1b2c3',
      location: 'Remote, LATAM',
      remote: true,
      team: 'Payments',
      description: 'Globex moves money.\n\nWe are remote.\n\nRequirements:\n- Node.js\n- PostgreSQL\n\nApply today.',
      publishedAt: new Date(1_796_000_000_000),
    });
    // Hybrid is not remote, the department stands in for a missing team, and an http link is dropped.
    expect(designer).toMatchObject({ remote: false, team: 'Design' });
    expect(data).toMatchObject({ remote: null, url: null, description: null });
  });

  it('reads Ashby: skips unlisted postings, and falls back to the URL as the id', () => {
    expect(parseBoard('ashby', ashby)).toEqual([
      {
        externalId: 'uuid-1',
        title: 'Fullstack Engineer',
        url: 'https://jobs.ashbyhq.com/initech/uuid-1',
        location: 'Remote - Americas',
        remote: true,
        team: 'Reporting',
        description: 'Initech builds reports.',
        publishedAt: new Date('2026-11-28T16:00:00.000Z'),
      },
      {
        externalId: 'https://jobs.ashbyhq.com/initech/uuid-3',
        title: 'No id, only a URL',
        url: 'https://jobs.ashbyhq.com/initech/uuid-3',
        location: null,
        remote: false,
        team: null,
        description: null,
        publishedAt: null,
      },
    ]);
  });

  it('cuts every text to the limits of a job', () => {
    const [posting] = parseBoard('ashby', {
      jobs: [{ id: 'x', title: 'T'.repeat(500), location: 'L'.repeat(500), descriptionPlain: 'D'.repeat(30_000) }],
    })!;
    expect(posting.title).toHaveLength(200);
    expect(posting.location).toHaveLength(200);
    expect(posting.description).toHaveLength(20_000);
  });

  it('refuses an answer whose outer shape is wrong', () => {
    expect(parseBoard('greenhouse', lever)).toBeNull();
    expect(parseBoard('lever', greenhouse)).toBeNull();
    expect(parseBoard('ashby', { jobs: 'none' })).toBeNull();
    expect(parseBoard('ashby', null)).toBeNull();
  });

  it('reads an empty board as no postings', () => {
    expect(parseBoard('greenhouse', { jobs: [], meta: { total: 0 } })).toEqual([]);
    expect(parseBoard('lever', [])).toEqual([]);
  });
});
