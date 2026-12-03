import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, type Repository } from 'typeorm';
import type { Job } from '../jobs/job.entity.js';
import { createJobSchema } from '../jobs/jobs.schemas.js';
import { JobsService } from '../jobs/jobs.service.js';
import { RadarPosting, type RadarPostingStatus } from './radar-posting.entity.js';
import { MAX_INBOX } from './radar.schemas.js';

/** The Radar inbox (decision 059). Always by the user's own id: another user's posting is "not found". */
@Injectable()
export class RadarPostingsService {
  constructor(
    @InjectRepository(RadarPosting) private readonly postings: Repository<RadarPosting>,
    private readonly jobs: JobsService,
  ) {}

  /** The user's postings with this status, newest first, with whether a job of theirs has the same URL. */
  async list(userId: string, status: RadarPostingStatus): Promise<{ posting: RadarPosting; alreadyInJobs: boolean }[]> {
    const postings = await this.postings
      .createQueryBuilder('posting')
      .innerJoinAndSelect('posting.source', 'source')
      .where('posting.userId = :userId', { userId })
      .andWhere('posting.status = :status', { status })
      .orderBy('posting.firstSeenAt', 'DESC')
      .addOrderBy('posting.publishedAt', 'DESC', 'NULLS LAST')
      .addOrderBy('posting.title', 'ASC')
      .take(MAX_INBOX)
      .getMany();

    const urls = [...new Set(postings.map((posting) => posting.url).filter((url): url is string => !!url))];
    const known = new Set(
      urls.length === 0
        ? []
        : (
            await this.postings.manager
              .createQueryBuilder()
              .select('job.url', 'url')
              .from('jobs', 'job')
              .where('job.user_id = :userId AND job.url = ANY(:urls)', { userId, urls })
              .getRawMany<{ url: string }>()
          ).map(({ url }) => url),
    );
    return postings.map((posting) => ({ posting, alreadyInJobs: !!posting.url && known.has(posting.url) }));
  }

  /**
   * Turns the posting into a job "to review" with the Radar as its source, and marks it added. The posting is claimed
   * first, so two clicks never make two jobs; if the job cannot be created, the posting goes back as it was.
   */
  async add(userId: string, id: string): Promise<Job> {
    const posting = await this.findOne(userId, id);
    if (posting.status === 'added') {
      throw postingAdded();
    }
    const { affected } = await this.postings.update(
      { id, userId, status: Not('added') },
      { status: 'added' },
    );
    if (!affected) {
      throw postingAdded();
    }

    let job: Job;
    try {
      job = await this.jobs.create(
        userId,
        createJobSchema.parse({
          company: posting.source!.company,
          title: posting.title,
          url: posting.url,
          source: 'radar',
          workMode: posting.remote ? 'remote' : null,
          location: posting.location,
          description: posting.description,
          status: 'to_review',
        }),
      );
    } catch (error) {
      await this.postings.update({ id, userId }, { status: posting.status });
      throw error;
    }
    await this.postings.update({ id, userId }, { jobId: job.id });
    return job;
  }

  /** Hides the posting for good. Dismissing it again changes nothing; an added one stays added. */
  async dismiss(userId: string, id: string): Promise<void> {
    const { affected } = await this.postings.update(
      { id, userId, status: In(['new', 'dismissed']) },
      { status: 'dismissed' },
    );
    if (!affected) {
      const posting = await this.findOne(userId, id);
      if (posting.status === 'added') {
        throw postingAdded();
      }
    }
  }

  private async findOne(userId: string, id: string): Promise<RadarPosting> {
    const posting = await this.postings.findOne({ where: { id, userId }, relations: { source: true } });
    if (!posting) {
      throw new NotFoundException({ statusCode: 404, error: 'radar_posting_not_found', message: 'Posting not found' });
    }
    return posting;
  }
}

function postingAdded(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'radar_posting_added',
    message: 'This posting is already among your jobs',
  });
}
