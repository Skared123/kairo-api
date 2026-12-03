import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { User } from '../users/user.entity.js';

/**
 * The user's Radar filter (decision 060) and when their companies were last checked (decision 061): one row per user,
 * created on the first save or the first check.
 */
@Entity('radar_settings')
export class RadarSettings {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'radar_settings_pkey' })
  userId: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'radar_settings_user_id_fkey' })
  user?: User;

  /** A title must contain one of them; empty means any title. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  includeKeywords: string[];

  /** A title containing any of them is skipped. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  excludeKeywords: string[];

  /** Only postings their board says are remote. */
  @Column({ type: 'boolean', default: false })
  remoteOnly: boolean;

  /** When this user's companies were last checked, or null before the first check. */
  @Column({ type: 'timestamptz', nullable: true })
  lastRunAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
