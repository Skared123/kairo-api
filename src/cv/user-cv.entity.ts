import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { User } from '../users/user.entity.js';

/**
 * The user's CV as text (decision 045): one row per user, created on the first save. It is personal data: it lives
 * only in the database, never in the repository or the logs, and leaves the machine only in an analysis (v0.6).
 */
@Entity('user_cvs')
export class UserCv {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'user_cvs_pkey' })
  userId: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'user_cvs_user_id_fkey' })
  user?: User;

  /** As the user pasted it. */
  @Column({ type: 'text' })
  content: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
