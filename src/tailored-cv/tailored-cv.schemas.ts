import { z } from 'zod';
import { ANALYSIS_LANGUAGES } from '../analysis/analysis.enums.js';
import { tailoredCvContentSchema, tailoredCvOutputSchema } from './tailored-cv-content.schema.js';
import type { TailoredCv } from './tailored-cv.entity.js';

export const generateTailoredCvSchema = z.strictObject({
  /** The language to write it in, chosen by the user (decision 054). */
  language: z.enum(ANALYSIS_LANGUAGES),
});
export type GenerateTailoredCvDto = z.infer<typeof generateTailoredCvSchema>;

/** The user's edits: the whole content, held to the same schema as the model's answer (decision 052). */
export const editTailoredCvSchema = z.strictObject({ content: tailoredCvContentSchema });
export type EditTailoredCvDto = z.infer<typeof editTailoredCvSchema>;

export const tailoredCvSchema = tailoredCvOutputSchema.extend({
  language: z.enum(ANALYSIS_LANGUAGES),
  edited: z.boolean(),
  model: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The CV changed since it was generated. */
  cvChanged: z.boolean(),
  /** The job's description changed since it was generated. */
  descriptionChanged: z.boolean(),
});
export type TailoredCvResponse = z.infer<typeof tailoredCvSchema>;

/** The response never carries the owner or the hashes: only whether the CV or the description changed since. */
export function toTailoredCvResponse(
  cv: TailoredCv,
  changed: { cvChanged: boolean; descriptionChanged: boolean },
): TailoredCvResponse {
  return {
    content: cv.content,
    changes: cv.changes,
    language: cv.language,
    edited: cv.edited,
    model: cv.model,
    createdAt: cv.createdAt.toISOString(),
    updatedAt: cv.updatedAt.toISOString(),
    ...changed,
  };
}
