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
