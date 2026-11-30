import { z } from 'zod';
import { analysisOutputSchema } from './analysis-output.schema.js';
import { ANALYSIS_LANGUAGES } from './analysis.enums.js';
import type { JobAnalysis } from './job-analysis.entity.js';

export const runAnalysisSchema = z.strictObject({
  /** The language to write it in: the one the user reads kairo-web in. */
  language: z.enum(ANALYSIS_LANGUAGES),
});
export type RunAnalysisDto = z.infer<typeof runAnalysisSchema>;

export const analysisSchema = analysisOutputSchema.extend({
  language: z.enum(ANALYSIS_LANGUAGES),
  model: z.string(),
  createdAt: z.iso.datetime(),
  /** The CV changed since the analysis read it. */
  cvChanged: z.boolean(),
  /** The job's description changed since the analysis read it. */
  descriptionChanged: z.boolean(),
});
export type AnalysisResponse = z.infer<typeof analysisSchema>;

export const aiStatusSchema = z.object({
  /** Whether ANTHROPIC_API_KEY is set, so analyses can run. */
  configured: z.boolean(),
});
export type AiStatusResponse = z.infer<typeof aiStatusSchema>;

/** The response never carries the owner or the hashes: only whether the CV or the description changed since. */
export function toAnalysisResponse(
  analysis: JobAnalysis,
  changed: { cvChanged: boolean; descriptionChanged: boolean },
): AnalysisResponse {
  return {
    fit: analysis.fit,
    fitReason: analysis.fitReason,
    requirements: analysis.requirements,
    prepTopics: analysis.prepTopics,
    language: analysis.language,
    model: analysis.model,
    createdAt: analysis.createdAt.toISOString(),
    ...changed,
  };
}
