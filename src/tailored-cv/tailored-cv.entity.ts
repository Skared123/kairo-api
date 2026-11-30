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
import type { TailoredCvChange, TailoredCvContent } from './tailored-cv-content.schema.js';

/**
 * The CV tailored to a job (decision 052): one row per job, replaced when it is generated again and changed by the
 * user's edits. It keeps hashes of the CV and the description it read, like an analysis. Every query filters by the
 * user.
 */
@Entity('tailored_cvs')
export class TailoredCv {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'tailored_cvs_pkey' })
  jobId: string;

  @OneToOne(() => Job, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'tailored_cvs_job_id_fkey' })
  job?: Relation<Job>;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'tailored_cvs_user_id_fkey' })
  user?: User;

  @Column({ type: 'enum', enum: ANALYSIS_LANGUAGES, enumName: 'tailored_cv_language' })
  language: AnalysisLanguage;

  /** Checked by tailoredCvContentSchema before it is saved, from the model or from the user. */
  @Column({ type: 'jsonb' })
  content: TailoredCvContent;

  /** What the model changed and why (decision 051). */
  @Column({ type: 'jsonb' })
  changes: TailoredCvChange[];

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
