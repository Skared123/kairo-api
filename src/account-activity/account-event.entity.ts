import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../users/user.entity.js';

/** A reset by the admin, or a change by the user (decision 055). */
export const ACCOUNT_EVENT_TYPES = ['password_reset', 'password_changed'] as const;
export type AccountEventType = (typeof ACCOUNT_EVENT_TYPES)[number];

/**
 * One reset or change of an account's password (decision 055). Written in the same transaction as the change, never
 * edited or deleted through the API, and read only by its owner: there is no admin route to it. Deleted with the user.
 * See docs/design/v0.7.1-small-items.md.
 */
@Entity('account_events')
@Index('account_events_user_id_idx', ['userId'])
export class AccountEvent {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'account_events_pkey' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'account_events_user_id_fkey' })
  user?: User;

  @Column({ type: 'enum', enum: ACCOUNT_EVENT_TYPES, enumName: 'account_event_type' })
  type: AccountEventType;

  @CreateDateColumn({ type: 'timestamptz' })
  occurredAt: Date;

  /** When the user dismissed the notice of a reset. Null until then, and always null for a change. */
  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;
}
