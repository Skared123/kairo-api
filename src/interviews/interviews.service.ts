import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { JobContact } from '../contacts/job-contact.entity.js';
import { isForeignKeyViolation, violatedConstraint } from '../database/postgres-errors.js';
import { BEFORE_INTERVIEWING } from '../jobs/job.enums.js';
import { Job } from '../jobs/job.entity.js';
import { JobsService } from '../jobs/jobs.service.js';
import { InterviewContact } from './interview-contact.entity.js';
import { Interview } from './interview.entity.js';
import type { CreateInterviewDto, UpdateInterviewDto } from './interviews.schemas.js';

/** A contact that is missing, another user's or not linked to the job: the same answer, so it reveals nothing. */
function contactNotLinked(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'contact_not_linked',
    message: 'Contact not linked to the job',
  });
}

/**
 * The current user's interviews (decisions 078 and 081). Every method takes the user's id and filters by it; the job
 * and the contacts come from the request and are checked against the user every time.
 */
@Injectable()
export class InterviewsService {
  constructor(
    @InjectRepository(Interview) private readonly interviews: Repository<Interview>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(JobContact) private readonly jobContacts: Repository<JobContact>,
    private readonly jobsService: JobsService,
    private readonly dataSource: DataSource,
  ) {}

  /** The job's interviews, the soonest first. */
  async listForJob(userId: string, jobId: string): Promise<Interview[]> {
    await this.assertOwnJob(userId, jobId);
    return this.withContacts(userId)
      .andWhere('interview.jobId = :jobId', { jobId })
      .orderBy('interview.startsAt', 'ASC')
      .addOrderBy('interview.createdAt', 'ASC')
      .getMany();
  }

  /**
   * Schedules the interview and, with `moveToInterviewing`, moves a job that has not reached Interviewing yet, through
   * the jobs service so the move is recorded in its history (decisions 028 and 080). Any other stage is left alone.
   */
  async create(
    userId: string,
    jobId: string,
    { contactIds = [], moveToInterviewing = false, ...fields }: CreateInterviewDto,
  ): Promise<Interview> {
    await this.assertOwnJob(userId, jobId);
    const ids = [...new Set(contactIds)];
    await this.assertLinkedToJob(userId, jobId, ids);
    const { id } = await this.write(async (manager) => {
      const interview = await manager.save(
        this.interviews.create({ ...fields, startsAt: new Date(fields.startsAt), jobId, userId }),
      );
      await this.insertContacts(manager, interview.id, ids);
      if (moveToInterviewing) {
        // Locked, so a move made meanwhile cannot slip between this check and the move.
        const job = await manager.findOneOrFail(Job, {
          where: { id: jobId, userId },
          lock: { mode: 'pessimistic_write' },
        });
        if ((BEFORE_INTERVIEWING as readonly string[]).includes(job.status)) {
          await this.jobsService.changeStatusWithin(manager, userId, jobId, 'interviewing');
        }
      }
      return interview;
    });
    return this.findOne(userId, id);
  }

  async update(
    userId: string,
    id: string,
    { contactIds, startsAt, ...fields }: UpdateInterviewDto,
  ): Promise<Interview> {
    const interview = await this.findOne(userId, id);
    const ids = contactIds && [...new Set(contactIds)];
    if (ids) {
      // The contacts already on the interview stay valid even if unlinked from the job since (decision 081).
      const current = new Set(interview.contactLinks?.map((link) => link.contactId));
      await this.assertLinkedToJob(
        userId,
        interview.jobId,
        ids.filter((contactId) => !current.has(contactId)),
      );
    }
    Object.assign(interview, fields);
    if (startsAt !== undefined) {
      interview.startsAt = new Date(startsAt);
    }
    // Saved apart from the interview, so the loaded relation must not be saved with it.
    delete interview.contactLinks;
    await this.write(async (manager) => {
      await manager.save(interview);
      if (ids) {
        await manager.delete(InterviewContact, { interviewId: id });
        await this.insertContacts(manager, id, ids);
      }
    });
    return this.findOne(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { affected } = await this.interviews.delete({ id, userId });
    if (!affected) {
      throw new NotFoundException('Interview not found');
    }
  }

  async findOne(userId: string, id: string): Promise<Interview> {
    const interview = await this.withContacts(userId).andWhere('interview.id = :id', { id }).getOne();
    if (!interview) {
      throw new NotFoundException('Interview not found');
    }
    return interview;
  }

  /**
   * The user's interviews with their contacts. The join repeats the owner check, so a link could never show another
   * user's contact even if one existed.
   */
  private withContacts(userId: string) {
    return this.interviews
      .createQueryBuilder('interview')
      .leftJoinAndSelect('interview.contactLinks', 'link')
      .leftJoinAndSelect('link.contact', 'contact', 'contact.userId = interview.userId')
      .where('interview.userId = :userId', { userId });
  }

  /** The job in the URL: missing or another user's is "not found". */
  private async assertOwnJob(userId: string, jobId: string): Promise<void> {
    if (!(await this.jobs.existsBy({ id: jobId, userId }))) {
      throw new NotFoundException('Job not found');
    }
  }

  /** Every contact must be the user's and linked to the job (decision 081). */
  private async assertLinkedToJob(userId: string, jobId: string, contactIds: string[]): Promise<void> {
    if (contactIds.length === 0) {
      return;
    }
    const linked = await this.jobContacts
      .createQueryBuilder('link')
      .innerJoin('link.contact', 'contact', 'contact.userId = :userId', { userId })
      .where('link.jobId = :jobId', { jobId })
      .andWhere('link.contactId IN (:...contactIds)', { contactIds })
      .getCount();
    if (linked !== contactIds.length) {
      throw contactNotLinked();
    }
  }

  private async insertContacts(manager: EntityManager, interviewId: string, contactIds: string[]): Promise<void> {
    if (contactIds.length > 0) {
      await manager.insert(
        InterviewContact,
        contactIds.map((contactId) => ({ interviewId, contactId })),
      );
    }
  }

  /** Runs the writes in one transaction; a job or contact deleted since it was checked gets its usual answer. */
  private async write<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(work);
    } catch (error) {
      if (!isForeignKeyViolation(error)) {
        throw error;
      }
      throw violatedConstraint(error) === 'interviews_job_id_fkey'
        ? new NotFoundException('Job not found')
        : contactNotLinked();
    }
  }
}
