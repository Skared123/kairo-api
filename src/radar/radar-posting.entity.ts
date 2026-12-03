import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Job } from '../jobs/job.entity.js';
import { User } from '../users/user.entity.js';
import { RadarSource } from './radar-source.entity.js';

/** New in the inbox, added to the jobs, or dismissed for good (decision 059). */
export const RADAR_POSTING_STATUSES = ['new', 'added', 'dismissed'] as const;
export type RadarPostingStatus = (typeof RADAR_POSTING_STATUSES)[number];

/**
 * A posting the Radar found on one of the user's companies' boards and that passed the filter (decisions 059, 060).
 * Stored once per board posting, so a dismissed one never comes back. See docs/design/v0.8-radar.md.
 */
@Entity('radar_postings')
@Index('radar_postings_source_id_external_id_key', ['sourceId', 'externalId'], { unique: true })
@Index('radar_postings_user_id_status_idx', ['userId', 'status'])
export class RadarPosting {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'radar_postings_pkey' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'radar_postings_user_id_fkey' })
  user?: User;

  /** The company whose board listed it. Removing the company removes its postings. */
  @Column({ type: 'uuid' })
  sourceId: string;

  @ManyToOne(() => RadarSource, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'source_id', foreignKeyConstraintName: 'radar_postings_source_id_fkey' })
  source?: RadarSource;

  /** The posting's id on its board. */
  @Column({ type: 'text' })
  externalId: string;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  @Column({ type: 'text', nullable: true })
  location: string | null;

  /** Null when the board does not say. */
  @Column({ type: 'boolean', nullable: true })
  remote: boolean | null;

  @Column({ type: 'text', nullable: true })
  team: string | null;

  /** Plain text; it becomes the job's description when added. */
  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'enum', enum: RADAR_POSTING_STATUSES, enumName: 'radar_posting_status', default: 'new' })
  status: RadarPostingStatus;

  /** The job it became. Deleting the job keeps the posting, added. */
  @Column({ type: 'uuid', nullable: true })
  jobId: string | null;

  @ManyToOne(() => Job, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'radar_postings_job_id_fkey' })
  job?: Job | null;

  /** When the check that found it ran. */
  @CreateDateColumn({ type: 'timestamptz' })
  firstSeenAt: Date;

  /** When a check stopped finding it on the board; null while it is published. */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;
}
