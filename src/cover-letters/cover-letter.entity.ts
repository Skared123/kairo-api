import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { ANALYSIS_LANGUAGES, type AnalysisLanguage } from '../analysis/analysis.enums.js';
import { Job } from '../jobs/job.entity.js';
import { User } from '../users/user.entity.js';
import type { CoverLetterContent, CoverLetterEvidence } from './cover-letter-content.schema.js';

/**
 * The cover letter for a job (decision 070): one row per job, replaced when it is generated again and changed by the
 * user's edits. It keeps hashes of the CV and the description it read, like a tailored CV. Every query filters by the
 * user.
 */
@Entity('cover_letters')
export class CoverLetter {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'cover_letters_pkey' })
  jobId: string;

  @OneToOne(() => Job, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'cover_letters_job_id_fkey' })
  job?: Relation<Job>;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'cover_letters_user_id_fkey' })
  user?: User;

  /** The tailored CV's languages (decision 054). */
  @Column({ type: 'enum', enum: ANALYSIS_LANGUAGES, enumName: 'tailored_cv_language' })
  language: AnalysisLanguage;

  /** The user's note for this letter (decision 068); kept so generating again starts from it. */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Checked by coverLetterContentSchema before it is saved, from the model or from the user. */
  @Column({ type: 'jsonb' })
  content: CoverLetterContent;

  /** Each claim about the user and where it comes from, as generated (decision 067). */
  @Column({ type: 'jsonb' })
  evidence: CoverLetterEvidence[];

  /** Whether the user edited it since it was generated. */
  @Column({ type: 'boolean', default: false })
  edited: boolean;

  @Column({ type: 'text' })
  model: string;

  @Column({ type: 'text' })
  cvHash: string;

  @Column({ type: 'text' })
  descriptionHash: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
