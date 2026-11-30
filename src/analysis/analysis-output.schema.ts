import { z } from 'zod';
import { skillName } from '../learning/learning.schemas.js';
import { FITS, IMPORTANCES, MATCHES } from './analysis.enums.js';

/**
 * What the model answers, and what an analysis keeps (decision 047). The model's answer is untrusted input
 * (CLAUDE.md, hard rules): it is held to this schema before anything is saved. The limits the API cannot enforce
 * (lengths, list sizes) are checked here, in code.
 */
export const analysisOutputSchema = z.strictObject({
  fit: z.enum(FITS).describe('How well the CV fits the posting as a whole.'),
  fitReason: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .describe('One or two sentences on why: what fits best, and the main gaps.'),
  requirements: z
    .array(
      z.strictObject({
        text: z.string().trim().min(1).max(200).describe('What the posting asks for, in a few words.'),
        importance: z.enum(IMPORTANCES).describe('Whether the posting requires it or only would like it.'),
        match: z.enum(MATCHES).describe('Whether the CV shows it fully, in part, or not at all.'),
        evidence: z
          .string()
          .trim()
          .min(1)
          .max(400)
          .nullable()
          .describe('The part of the CV that shows it, briefly; null when it is missing.'),
        skill: skillName
          .nullable()
          .describe('The skill or technology it names, as a short name such as "Kubernetes"; null if none.'),
      }),
    )
    .min(1)
    .max(30)
    .describe('Every requirement the posting states, required ones first.'),
  prepTopics: z
    .array(
      z.strictObject({
        topic: z.string().trim().min(1).max(200).describe('Something to prepare for the interviews.'),
        why: z.string().trim().min(1).max(400).describe('Why it matters for this posting and this CV.'),
      }),
    )
    .max(10)
    .describe('What to prepare for the interviews, most important first.'),
});
export type AnalysisOutput = z.infer<typeof analysisOutputSchema>;
export type AnalysisRequirement = AnalysisOutput['requirements'][number];
export type PrepTopic = AnalysisOutput['prepTopics'][number];
