import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Job } from '../jobs/job.entity.js';
import { User } from '../users/user.entity.js';
import type { AnalysisRequirement, PrepTopic } from './analysis-output.schema.js';
import { ANALYSIS_LANGUAGES, FITS, type AnalysisLanguage, type Fit } from './analysis.enums.js';

/**
 * The latest analysis of a job (decision 046): one row per job, replaced when it runs again. It keeps hashes of the CV
 * and the description it read, so the job's page can say when either changed since. Every query filters by the user.
 */
@Entity('job_analyses')
export class JobAnalysis {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'job_analyses_pkey' })
  jobId: string;

  @OneToOne(() => Job, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'job_analyses_job_id_fkey' })
  job?: Relation<Job>;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'job_analyses_user_id_fkey' })
  user?: User;

  @Column({ type: 'enum', enum: FITS, enumName: 'job_fit' })
  fit: Fit;

  @Column({ type: 'text' })
  fitReason: string;

  /** Checked by analysisOutputSchema before it is saved. */
  @Column({ type: 'jsonb' })
  requirements: AnalysisRequirement[];

  /** Checked by analysisOutputSchema before it is saved. */
  @Column({ type: 'jsonb' })
  prepTopics: PrepTopic[];

  @Column({ type: 'enum', enum: ANALYSIS_LANGUAGES, enumName: 'analysis_language' })
  language: AnalysisLanguage;

  /** The model that answered: the requested one, or its fallback. */
  @Column({ type: 'text' })
  model: string;

  /** SHA-256 of the CV it read. */
  @Column({ type: 'text' })
  cvHash: string;

  /** SHA-256 of the description it read. */
  @Column({ type: 'text' })
  descriptionHash: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
