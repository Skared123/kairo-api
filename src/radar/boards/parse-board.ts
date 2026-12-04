import { z } from 'zod';
import { toBoardPosting, type BoardPosting, type BoardProvider } from './board-posting.js';
import { htmlToText } from './html-to-text.js';

/**
 * Turning each provider's answer into postings (docs/design/v0.8-radar.md). A board's answer is untrusted input: the
 * outer shape must match or the whole answer is refused (`null`), and each posting is read on its own, so one odd
 * posting is skipped instead of failing the board. Fields are optional wherever a provider may leave them out.
 */
export function parseBoard(provider: BoardProvider, body: unknown): BoardPosting[] | null {
  const jobs = PARSERS[provider].list.safeParse(body);
  if (!jobs.success) {
    return null;
  }
  const postings: BoardPosting[] = [];
  for (const raw of jobs.data) {
    const job = PARSERS[provider].job.safeParse(raw);
    const posting = job.success ? PARSERS[provider].toPosting(job.data as never) : null;
    if (posting) {
      postings.push(posting);
    }
  }
  return postings;
}

const optionalText = z.string().nullish();

/** Greenhouse Job Board API, `GET /v1/boards/<board>/jobs?content=true`. */
const greenhouseJob = z.object({
  id: z.number().int(),
  title: z.string(),
  absolute_url: optionalText,
  location: z.object({ name: optionalText }).nullish(),
  /** HTML, with its own tags turned into entities. */
  content: optionalText,
  departments: z.array(z.object({ name: optionalText })).nullish(),
  first_published: optionalText,
  updated_at: optionalText,
});

function greenhousePosting(job: z.infer<typeof greenhouseJob>): BoardPosting | null {
  const location = job.location?.name;
  return toBoardPosting({
    externalId: String(job.id),
    title: job.title,
    url: job.absolute_url,
    location,
    // Greenhouse has no workplace field: only its location can say "remote" (decision 060).
    remote: location && /remote/i.test(location) ? true : null,
    team: job.departments?.find((department) => department.name)?.name,
    description: job.content ? htmlToText(htmlToText(job.content)) : null,
    publishedAt: job.first_published ?? job.updated_at,
  });
}

/** Lever Postings API, `GET /v0/postings/<board>?mode=json`. */
const leverJob = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: optionalText,
  categories: z.object({ location: optionalText, team: optionalText, department: optionalText }).nullish(),
  workplaceType: optionalText,
  descriptionPlain: optionalText,
  lists: z.array(z.object({ text: optionalText, content: optionalText })).nullish(),
  additionalPlain: optionalText,
  createdAt: z.number().nullish(),
});

function leverPosting(job: z.infer<typeof leverJob>): BoardPosting | null {
  // The description, then each list ("Requirements:" and its items), then the closing text, as the posting reads.
  const lists = (job.lists ?? []).map((list) =>
    [list.text?.trim(), list.content ? htmlToText(list.content) : null].filter(Boolean).join('\n'),
  );
  const description = [job.descriptionPlain?.trim(), ...lists, job.additionalPlain?.trim()]
    .filter(Boolean)
    .join('\n\n');
  return toBoardPosting({
    externalId: job.id,
    title: job.text,
    url: job.hostedUrl,
    location: job.categories?.location,
    remote: workplace(job.workplaceType, { remote: 'remote', notRemote: ['on-site', 'hybrid'] }),
    team: job.categories?.team ?? job.categories?.department,
    description,
    publishedAt: job.createdAt,
  });
}

/** Ashby public job posting API, `GET /posting-api/job-board/<board>`. */
const ashbyJob = z.object({
  /** Not in Ashby's docs, but in its answers; `jobUrl` is the fallback. */
  id: optionalText,
  jobUrl: optionalText,
  title: z.string(),
  location: optionalText,
  department: optionalText,
  team: optionalText,
  isListed: z.boolean().nullish(),
  workplaceType: optionalText,
  descriptionPlain: optionalText,
  publishedAt: optionalText,
});

function ashbyPosting(job: z.infer<typeof ashbyJob>): BoardPosting | null {
  // Unlisted postings are only for people with the direct link (Ashby's docs).
  if (job.isListed === false) {
    return null;
  }
  return toBoardPosting({
    externalId: job.id ?? job.jobUrl,
    title: job.title,
    url: job.jobUrl,
    location: job.location,
    remote: workplace(job.workplaceType, { remote: 'Remote', notRemote: ['OnSite', 'Hybrid'] }),
    team: job.team ?? job.department,
    description: job.descriptionPlain,
    publishedAt: job.publishedAt,
  });
}

/** Whether a workplace type means remote: true, false, or null for an unknown or unspecified one. Hybrid is not. */
function workplace(value: string | null | undefined, { remote, notRemote }: { remote: string; notRemote: string[] }) {
  if (value === remote) {
    return true;
  }
  return value && notRemote.includes(value) ? false : null;
}

const PARSERS = {
  greenhouse: {
    list: z.object({ jobs: z.array(z.unknown()) }).transform(({ jobs }) => jobs),
    job: greenhouseJob,
    toPosting: greenhousePosting,
  },
  lever: { list: z.array(z.unknown()), job: leverJob, toPosting: leverPosting },
  // The same API and answer as Lever's, from the EU host (Lever's postings-api README).
  lever_eu: { list: z.array(z.unknown()), job: leverJob, toPosting: leverPosting },
  ashby: {
    list: z.object({ jobs: z.array(z.unknown()) }).transform(({ jobs }) => jobs),
    job: ashbyJob,
    toPosting: ashbyPosting,
  },
} satisfies Record<
  BoardProvider,
  { list: z.ZodType<unknown[]>; job: z.ZodType; toPosting: (job: never) => BoardPosting | null }
>;
