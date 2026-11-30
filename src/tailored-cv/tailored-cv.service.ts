import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Claude, ClaudeError, type ClaudeFailure } from '../ai/claude.service.js';
import { JobAnalysis } from '../analysis/job-analysis.entity.js';
import { CvService } from '../cv/cv.service.js';
import { Job } from '../jobs/job.entity.js';
import { fromModelOutput, tailoredCvModelSchema, tailoredCvOutputSchema } from './tailored-cv-content.schema.js';
import { TailoredCv } from './tailored-cv.entity.js';
import { TAILORED_CV_SYSTEM_PROMPT, tailoredCvUserMessage } from './tailored-cv.prompt.js';
import type { EditTailoredCvDto, GenerateTailoredCvDto } from './tailored-cv.schemas.js';

/** SHA-256 of a text, to tell later whether it changed without keeping a copy. */
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** A tailored CV with whether the CV or the description changed since it was generated. */
export interface TailoredCvWithChanges {
  tailoredCv: TailoredCv;
  cvChanged: boolean;
  descriptionChanged: boolean;
}

/**
 * The CVs tailored to the user's jobs (docs/design/v0.7-tailored-cv.md). A job is always looked up by the user's own
 * id first: another user's job is "not found", and so is its tailored CV.
 */
@Injectable()
export class TailoredCvService {
  constructor(
    @InjectRepository(TailoredCv) private readonly tailoredCvs: Repository<TailoredCv>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(JobAnalysis) private readonly analyses: Repository<JobAnalysis>,
    private readonly cv: CvService,
    private readonly claude: Claude,
  ) {}

  async get(userId: string, jobId: string): Promise<TailoredCvWithChanges> {
    const job = await this.findOwnJob(userId, jobId);
    return this.withChanges(await this.findTailoredCv(userId, jobId), job, await this.cvContent(userId));
  }

  /** Has Claude tailor the CV to the job, and replaces the previous one, edits included (decision 052). */
  async generate(userId: string, jobId: string, { language }: GenerateTailoredCvDto): Promise<TailoredCvWithChanges> {
    const job = await this.findOwnJob(userId, jobId);
    if (!this.claude.isConfigured()) {
      throw failure('not_configured');
    }
    const cv = await this.cvContent(userId);
    if (!cv) {
      throw new BadRequestException({ statusCode: 400, error: 'cv_missing', message: 'Save your CV first' });
    }
    const description = job.description?.trim();
    if (!description) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'description_missing',
        message: 'The job has no description',
      });
    }
    const analysis = await this.analyses.findOneBy({ jobId, userId });

    let result;
    try {
      result = await this.claude.generate({
        schema: tailoredCvModelSchema,
        system: TAILORED_CV_SYSTEM_PROMPT,
        user: tailoredCvUserMessage({
          company: job.company,
          title: job.title,
          description,
          requirements: analysis?.requirements ?? null,
          cv,
          language,
        }),
      });
    } catch (error) {
      throw error instanceof ClaudeError ? failure(error.failure) : error;
    }
    // The flatter answer the model wrote, held to the full schema: links must be http or https, and so on.
    const output = tailoredCvOutputSchema.safeParse(fromModelOutput(result.output));
    if (!output.success) {
      throw failure('invalid');
    }
    const now = new Date();
    await this.tailoredCvs.upsert(
      {
        jobId,
        userId,
        ...output.data,
        language,
        edited: false,
        model: result.model,
        cvHash: hash(cv),
        descriptionHash: hash(description),
        // Generating again makes a new CV: it was made now.
        createdAt: now,
        updatedAt: now,
      },
      ['jobId'],
    );
    return this.get(userId, jobId);
  }

  /** Saves the user's edits, already held to the schema, and marks the CV as edited. */
  async edit(userId: string, jobId: string, { content }: EditTailoredCvDto): Promise<TailoredCvWithChanges> {
    await this.findOwnJob(userId, jobId);
    const tailoredCv = await this.findTailoredCv(userId, jobId);
    tailoredCv.content = content;
    tailoredCv.edited = true;
    await this.tailoredCvs.save(tailoredCv);
    return this.get(userId, jobId);
  }

  private async findOwnJob(userId: string, jobId: string): Promise<Job> {
    const job = await this.jobs.findOneBy({ id: jobId, userId });
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    return job;
  }

  private async findTailoredCv(userId: string, jobId: string): Promise<TailoredCv> {
    const tailoredCv = await this.tailoredCvs.findOneBy({ jobId, userId });
    if (!tailoredCv) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'tailored_cv_not_found',
        message: 'Tailored CV not found',
      });
    }
    return tailoredCv;
  }

  /** The user's CV as Claude reads it: trimmed, empty when there is none. */
  private async cvContent(userId: string): Promise<string> {
    return (await this.cv.get(userId))?.content.trim() ?? '';
  }

  private withChanges(tailoredCv: TailoredCv, job: Job, cv: string): TailoredCvWithChanges {
    return {
      tailoredCv,
      cvChanged: hash(cv) !== tailoredCv.cvHash,
      descriptionChanged: hash(job.description?.trim() ?? '') !== tailoredCv.descriptionHash,
    };
  }
}

/** The HTTP answer for each reason a tailored CV could not be made (docs/design/v0.7-tailored-cv.md). */
function failure(reason: ClaudeFailure) {
  switch (reason) {
    case 'not_configured':
      return new ServiceUnavailableException({
        statusCode: 503,
        error: 'ai_not_configured',
        message: 'Set ANTHROPIC_API_KEY to turn on AI features',
      });
    case 'refused':
      return new BadGatewayException({ statusCode: 502, error: 'tailoring_refused', message: 'The model declined' });
    case 'invalid':
      return new BadGatewayException({
        statusCode: 502,
        error: 'tailoring_invalid',
        message: 'The model answered something that is not a valid CV',
      });
    case 'failed':
      return new BadGatewayException({
        statusCode: 502,
        error: 'tailoring_failed',
        message: 'The Claude API failed; try again',
      });
  }
}
