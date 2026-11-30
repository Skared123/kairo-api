import { z } from 'zod';
import type { UserCv } from './user-cv.entity.js';

/** The longest CV accepted: far more than a CV needs, small enough to send to the model. */
export const MAX_CV_LENGTH = 50_000;

/** The whole CV, replaced on every save. An empty one clears it. */
export const saveCvSchema = z.strictObject({
  content: z.string().trim().max(MAX_CV_LENGTH),
});
export type SaveCvDto = z.infer<typeof saveCvSchema>;

export const cvSchema = z.object({
  content: z.string(),
  /** Null before the first save. */
  updatedAt: z.iso.datetime().nullable(),
});
export type CvResponse = z.infer<typeof cvSchema>;

/** The response never carries the owner: the CV a user sees is theirs. */
export function toCvResponse(cv: UserCv | null): CvResponse {
  return { content: cv?.content ?? '', updatedAt: cv?.updatedAt.toISOString() ?? null };
}
