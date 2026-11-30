import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => text(max).nullable();

/**
 * A tailored CV in Harvard sections (docs/design/v0.7-tailored-cv.md). The model's answer and the user's edits are
 * held to the same schema; the limits the Claude API cannot enforce (lengths, list sizes) are checked here, in code.
 */
export const tailoredCvContentSchema = z.strictObject({
  header: z.strictObject({
    name: text(100).describe('The name exactly as the CV writes it.'),
    headline: optionalText(150).describe('One line on who the person is, aimed at the posting; null if none.'),
    location: optionalText(100).describe('City and country as the CV writes them; null if the CV has none.'),
    email: optionalText(320).describe('Exactly as in the CV; null if none.'),
    phone: optionalText(50).describe('Exactly as in the CV; null if none.'),
    links: z
      .array(
        z.strictObject({
          label: text(50).describe('Such as "LinkedIn", "GitHub" or "Portfolio".'),
          url: z
            .url({ protocol: /^https?$/ })
            .max(300)
            .describe('An http or https link exactly as in the CV.'),
        }),
      )
      .max(5)
      .describe('Only links the CV has.'),
  }),
  summary: optionalText(600).describe('Two or three lines aimed at the posting, from what the CV shows; or null.'),
  experience: z
    .array(
      z.strictObject({
        organization: text(150),
        location: optionalText(100),
        role: text(150),
        start: text(30).describe('As the CV writes it, such as "Jan 2022" or "2022".'),
        end: optionalText(30).describe('As the CV writes it; null for a current role.'),
        bullets: z
          .array(text(300))
          .max(8)
          .describe('Achievements from the CV, starting with an action verb, most relevant to the posting first.'),
      }),
    )
    .max(10)
    .describe('Reverse chronological order.'),
  projects: z
    .array(
      z.strictObject({
        name: text(150),
        description: optionalText(300),
        bullets: z.array(text(300)).max(6),
      }),
    )
    .max(6)
    .describe('Projects the CV mentions; an empty list if none.'),
  education: z
    .array(
      z.strictObject({
        institution: text(150),
        location: optionalText(100),
        degree: text(200),
        start: optionalText(30),
        end: optionalText(30),
        details: z.array(text(300)).max(4),
      }),
    )
    .max(6)
    .describe('Reverse chronological order; an empty list if the CV has none.'),
  skills: z
    .array(
      z.strictObject({
        label: text(50).describe('Such as "Languages", "Frameworks" or "Spoken languages".'),
        items: z.array(text(60)).min(1).max(30),
      }),
    )
    .max(8)
    .describe('Skills from the CV, grouped, the ones the posting asks for first.'),
});
export type TailoredCvContent = z.infer<typeof tailoredCvContentSchema>;

/** What the model answers: the CV, and what it changed and why, so the user can check it (decision 051). */
export const tailoredCvOutputSchema = z.strictObject({
  content: tailoredCvContentSchema,
  changes: z
    .array(
      z.strictObject({
        change: text(300).describe('What was chosen, moved, reworded or left out.'),
        reason: text(300).describe('Why, for this posting.'),
      }),
    )
    .max(12)
    .describe('The main changes from the original CV, most important first.'),
});
export type TailoredCvOutput = z.infer<typeof tailoredCvOutputSchema>;
export type TailoredCvChange = TailoredCvOutput['changes'][number];

// What the model is asked to write. The Claude API compiles the schema of a structured output into a grammar, and
// the full schema above, with a dozen "text or null" fields and a URL format, is too large for it. So the model gets
// this flatter one: an empty string where there is nothing, and links as text. Its answer then goes through
// fromModelOutput() and the full schema, which still checks everything, http and https links included.

const modelText = (max: number) => z.string().trim().min(1).max(max);
const modelOptional = (max: number, description: string) =>
  z.string().trim().max(max).describe(`${description} An empty string if none.`);

export const tailoredCvModelSchema = z.strictObject({
  content: z.strictObject({
    header: z.strictObject({
      name: modelText(100).describe('The name exactly as the CV writes it.'),
      headline: modelOptional(150, 'One line on who the person is, aimed at the posting.'),
      location: modelOptional(100, 'City and country as the CV writes them.'),
      email: modelOptional(320, 'Exactly as in the CV.'),
      phone: modelOptional(50, 'Exactly as in the CV.'),
      links: z
        .array(
          z.strictObject({
            label: modelText(50).describe('Such as "LinkedIn", "GitHub" or "Portfolio".'),
            url: modelText(300).describe('An http or https link exactly as in the CV.'),
          }),
        )
        .max(5)
        .describe('Only links the CV has.'),
    }),
    summary: modelOptional(600, 'Two or three lines aimed at the posting, from what the CV shows.'),
    experience: z
      .array(
        z.strictObject({
          organization: modelText(150),
          location: modelOptional(100, 'As the CV writes it.'),
          role: modelText(150),
          start: modelText(30).describe('As the CV writes it, such as "Jan 2022" or "2022".'),
          end: modelOptional(30, 'As the CV writes it; empty for a current role.'),
          bullets: z
            .array(modelText(300))
            .max(8)
            .describe('Achievements from the CV, starting with an action verb, most relevant to the posting first.'),
        }),
      )
      .max(10)
      .describe('Reverse chronological order.'),
    projects: z
      .array(
        z.strictObject({
          name: modelText(150),
          description: modelOptional(300, 'One line.'),
          bullets: z.array(modelText(300)).max(6),
        }),
      )
      .max(6)
      .describe('Projects the CV mentions; an empty list if none.'),
    education: z
      .array(
        z.strictObject({
          institution: modelText(150),
          location: modelOptional(100, 'As the CV writes it.'),
          degree: modelText(200),
          start: modelOptional(30, 'As the CV writes it.'),
          end: modelOptional(30, 'As the CV writes it.'),
          details: z.array(modelText(300)).max(4),
        }),
      )
      .max(6)
      .describe('Reverse chronological order; an empty list if the CV has none.'),
    skills: z
      .array(
        z.strictObject({
          label: modelText(50).describe('Such as "Languages", "Frameworks" or "Spoken languages".'),
          items: z.array(modelText(60)).min(1).max(30),
        }),
      )
      .max(8)
      .describe('Skills from the CV, grouped, the ones the posting asks for first.'),
  }),
  changes: z
    .array(
      z.strictObject({
        change: modelText(300).describe('What was chosen, moved, reworded or left out.'),
        reason: modelText(300).describe('Why, for this posting.'),
      }),
    )
    .max(12)
    .describe('The main changes from the original CV, most important first.'),
});
export type TailoredCvModelOutput = z.infer<typeof tailoredCvModelSchema>;

/** The model's answer with empty strings as null; tailoredCvOutputSchema then checks it whole. */
export function fromModelOutput({ content, changes }: TailoredCvModelOutput): unknown {
  const orNull = (value: string) => (value === '' ? null : value);
  return {
    content: {
      header: {
        ...content.header,
        headline: orNull(content.header.headline),
        location: orNull(content.header.location),
        email: orNull(content.header.email),
        phone: orNull(content.header.phone),
      },
      summary: orNull(content.summary),
      experience: content.experience.map((job) => ({ ...job, location: orNull(job.location), end: orNull(job.end) })),
      projects: content.projects.map((project) => ({ ...project, description: orNull(project.description) })),
      education: content.education.map((school) => ({
        ...school,
        location: orNull(school.location),
        start: orNull(school.start),
        end: orNull(school.end),
      })),
      skills: content.skills,
    },
    changes,
  };
}
