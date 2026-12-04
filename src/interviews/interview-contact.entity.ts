import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { Contact } from '../contacts/contact.entity.js';
import { Interview } from './interview.entity.js';

/**
 * A contact the interview is with (decision 081). The contact is linked to the interview's job when it is set, and stays
 * here if it is unlinked from the job later. Deleting either end removes the link only.
 */
@Entity('interview_contacts')
@Index('interview_contacts_contact_id_idx', ['contactId'])
export class InterviewContact {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'interview_contacts_pkey' })
  interviewId: string;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'interview_contacts_pkey' })
  contactId: string;

  @ManyToOne(() => Interview, (interview) => interview.contactLinks, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'interview_id', foreignKeyConstraintName: 'interview_contacts_interview_id_fkey' })
  // Relation<>: the two entities import each other, and ESM must not read Interview before it exists.
  interview?: Relation<Interview>;

  @ManyToOne(() => Contact, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contact_id', foreignKeyConstraintName: 'interview_contacts_contact_id_fkey' })
  contact?: Contact;
}
