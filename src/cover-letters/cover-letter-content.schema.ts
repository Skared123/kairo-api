import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => text(max).nullable();

/**
 * A cover letter in parts (docs/design/v0.10-cover-letters.md, decision 067). The model's answer and the user's edits
 * are held to the same schema; the limits the Claude API cannot enforce (lengths, list sizes) are checked here.
 */
export const coverLetterContentSchema = z.strictObject({
  sender: z.strictObject({
    name: text(100).describe('The name exactly as the CV writes it.'),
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
  greeting: text(150).describe('One line, to the person the note names or to the company team.'),
  paragraphs: z.array(text(1200)).min(2).max(5).describe('Three or four paragraphs, 250 to 400 words in all.'),
  closing: text(100).describe('One line before the signature, such as "Best regards,".'),
});
export type CoverLetterContent = z.infer<typeof coverLetterContentSchema>;

const evidenceSchema = z
  .array(
    z.strictObject({
      claim: text(300).describe('A statement the letter makes about the person.'),
      source: text(200).describe(
        'Where it comes from: the part of the CV, such as "Acme, first bullet", or "Your note".',
      ),
    }),
  )
  .max(15)
  .describe('Every statement the letter makes about the person, in the order the letter makes them.');

/** What the model answers: the letter, and where each claim about the user comes from (decision 067). */
export const coverLetterOutputSchema = z.strictObject({ content: coverLetterContentSchema, evidence: evidenceSchema });
export type CoverLetterOutput = z.infer<typeof coverLetterOutputSchema>;
export type CoverLetterEvidence = CoverLetterOutput['evidence'][number];

// What the model is asked to write: as for the tailored CV, an empty string where there is nothing and links as text,
// which keeps the grammar the Claude API compiles small. Its answer then goes through fromModelOutput() and the full
// schema, which still checks everything, http and https links included.

const modelText = (max: number) => z.string().trim().min(1).max(max);
const modelOptional = (max: number, description: string) =>
  z.string().trim().max(max).describe(`${description} An empty string if none.`);

export const coverLetterModelSchema = z.strictObject({
  content: z.strictObject({
    sender: z.strictObject({
      name: modelText(100).describe('The name exactly as the CV writes it.'),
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
    greeting: modelText(150).describe('One line, to the person the note names or to the company team.'),
    paragraphs: z.array(modelText(1200)).min(2).max(5).describe('Three or four paragraphs, 250 to 400 words in all.'),
    closing: modelText(100).describe('One line before the signature, such as "Best regards,".'),
  }),
  evidence: evidenceSchema,
});
export type CoverLetterModelOutput = z.infer<typeof coverLetterModelSchema>;

/** The model's answer with empty strings as null; coverLetterOutputSchema then checks it whole. */
export function fromModelOutput({ content, evidence }: CoverLetterModelOutput): unknown {
  const orNull = (value: string) => (value === '' ? null : value);
  const { sender } = content;
  return {
    content: {
      ...content,
      sender: {
        ...sender,
        location: orNull(sender.location),
        email: orNull(sender.email),
        phone: orNull(sender.phone),
      },
    },
    evidence,
  };
}
