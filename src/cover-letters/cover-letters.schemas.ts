import { z } from 'zod';
import { ANALYSIS_LANGUAGES } from '../analysis/analysis.enums.js';
import { coverLetterContentSchema, coverLetterOutputSchema } from './cover-letter-content.schema.js';
import type { CoverLetter } from './cover-letter.entity.js';

export const generateCoverLetterSchema = z.strictObject({
  /** The language to write it in, chosen by the user (decision 054). */
  language: z.enum(ANALYSIS_LANGUAGES),
  /** What the CV cannot say: why this company, what to stress, who reads it (decision 068). Blank means none. */
  note: z.string().trim().max(1000).optional(),
});
export type GenerateCoverLetterDto = z.infer<typeof generateCoverLetterSchema>;

/** The user's edits: the whole content, held to the same schema as the model's answer (decision 070). */
export const editCoverLetterSchema = z.strictObject({ content: coverLetterContentSchema });
export type EditCoverLetterDto = z.infer<typeof editCoverLetterSchema>;

export const coverLetterSchema = coverLetterOutputSchema.extend({
  language: z.enum(ANALYSIS_LANGUAGES),
  note: z.string().nullable(),
  edited: z.boolean(),
  model: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The CV changed since it was generated. */
  cvChanged: z.boolean(),
  /** The job's description changed since it was generated. */
  descriptionChanged: z.boolean(),
});
export type CoverLetterResponse = z.infer<typeof coverLetterSchema>;

/** The response never carries the owner or the hashes: only whether the CV or the description changed since. */
export function toCoverLetterResponse(
  letter: CoverLetter,
  changed: { cvChanged: boolean; descriptionChanged: boolean },
): CoverLetterResponse {
  return {
    content: letter.content,
    evidence: letter.evidence,
    language: letter.language,
    note: letter.note,
    edited: letter.edited,
    model: letter.model,
    createdAt: letter.createdAt.toISOString(),
    updatedAt: letter.updatedAt.toISOString(),
    ...changed,
  };
}
