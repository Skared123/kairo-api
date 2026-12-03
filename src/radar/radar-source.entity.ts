import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../users/user.entity.js';
import { BOARD_PROVIDERS, type BoardProvider } from './boards/board-posting.js';
import { BOARD_ERRORS, type BoardErrorReason } from './boards/job-boards.js';

/**
 * A company the Radar watches: its board on one provider (decision 058). Personal data: it lives only in the database.
 * Every query filters by the user. See docs/design/v0.8-radar.md.
 */
@Entity('radar_sources')
@Index('radar_sources_user_id_provider_board_key', ['userId', 'provider', 'board'], { unique: true })
export class RadarSource {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'radar_sources_pkey' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'radar_sources_user_id_fkey' })
  user?: User;

  @Column({ type: 'enum', enum: BOARD_PROVIDERS, enumName: 'board_provider' })
  provider: BoardProvider;

  /** The company's name on the provider, as in its careers page URL. */
  @Column({ type: 'text' })
  board: string;

  /** The name the user sees; the board's until renamed. */
  @Column({ type: 'text' })
  company: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastCheckedAt: Date | null;

  /** Why the last check of this company failed, or null when it worked. */
  @Column({ type: 'enum', enum: BOARD_ERRORS, enumName: 'board_error', nullable: true })
  lastError: BoardErrorReason | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
