/** The round an interview is (decision 078). */
export const INTERVIEW_KINDS = ['screening', 'technical', 'behavioral', 'team', 'final', 'other'] as const;
export type InterviewKind = (typeof INTERVIEW_KINDS)[number];

/** How it takes place (decision 078). */
export const INTERVIEW_FORMATS = ['video', 'phone', 'in_person'] as const;
export type InterviewFormat = (typeof INTERVIEW_FORMATS)[number];
