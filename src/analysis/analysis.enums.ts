/** How well the user's CV fits a posting (decision 047). */
export const FITS = ['high', 'medium', 'low'] as const;
export type Fit = (typeof FITS)[number];

/** Whether the posting requires something or only would like it. */
export const IMPORTANCES = ['required', 'nice_to_have'] as const;
export type Importance = (typeof IMPORTANCES)[number];

/** How the CV meets a requirement. */
export const MATCHES = ['met', 'partial', 'missing'] as const;
export type Match = (typeof MATCHES)[number];

/** The languages an analysis is written in: those of kairo-web. */
export const ANALYSIS_LANGUAGES = ['es', 'en'] as const;
export type AnalysisLanguage = (typeof ANALYSIS_LANGUAGES)[number];
