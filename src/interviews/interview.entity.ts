import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Job } from '../jobs/job.entity.js';
import { User } from '../users/user.entity.js';
import { INTERVIEW_FORMATS, INTERVIEW_KINDS, type InterviewFormat, type InterviewKind } from './interview.enums.js';
import { InterviewContact } from './interview-contact.entity.js';

/**
 * An interview for one of the user's jobs (decision 078): one row per round, at a moment in time. Every row belongs to
 * one user, and every query filters by it (CLAUDE.md, hard rules). See docs/design/v0.12-interviews.md.
 */
@Entity('interviews')
@Index('interviews_user_id_starts_at_idx', ['userId', 'startsAt'])
@Index('interviews_job_id_idx', ['jobId'])
export class Interview {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'interviews_pkey' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'interviews_user_id_fkey' })
  user?: User;

  /** Always one of the same user's jobs. Deleting the job deletes its interviews. */
  @Column({ type: 'uuid' })
  jobId: string;

  @ManyToOne(() => Job, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'interviews_job_id_fkey' })
  job?: Job;

  /** The moment it starts. The browser shows it in its own time zone (decision 078). */
  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'integer', nullable: true })
  durationMinutes: number | null;

  @Column({ type: 'enum', enum: INTERVIEW_KINDS, enumName: 'interview_kind' })
  kind: InterviewKind;

  @Column({ type: 'enum', enum: INTERVIEW_FORMATS, enumName: 'interview_format' })
  format: InterviewFormat;

  /** The call's link or the address. */
  @Column({ type: 'text', nullable: true })
  location: string | null;

  /** Written before: what to keep in mind. */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** Written after: how it went. */
  @Column({ type: 'text', nullable: true })
  debrief: string | null;

  /** Who it is with: contacts linked to the job (decision 081). Loaded only when asked for. */
  @OneToMany(() => InterviewContact, (link) => link.interview)
  contactLinks?: Relation<InterviewContact[]>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
