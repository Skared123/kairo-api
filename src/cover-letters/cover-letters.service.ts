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
import { coverLetterModelSchema, coverLetterOutputSchema, fromModelOutput } from './cover-letter-content.schema.js';
import { CoverLetter } from './cover-letter.entity.js';
import { COVER_LETTER_SYSTEM_PROMPT, coverLetterUserMessage } from './cover-letter.prompt.js';
import type { EditCoverLetterDto, GenerateCoverLetterDto } from './cover-letters.schemas.js';

/** SHA-256 of a text, to tell later whether it changed without keeping a copy. */
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** A cover letter with whether the CV or the description changed since it was generated. */
export interface CoverLetterWithChanges {
  letter: CoverLetter;
  cvChanged: boolean;
  descriptionChanged: boolean;
}

/**
 * The cover letters for the user's jobs (docs/design/v0.10-cover-letters.md). A job is always looked up by the user's
 * own id first: another user's job is "not found", and so is its letter.
 */
@Injectable()
export class CoverLettersService {
  constructor(
    @InjectRepository(CoverLetter) private readonly letters: Repository<CoverLetter>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(JobAnalysis) private readonly analyses: Repository<JobAnalysis>,
    private readonly cv: CvService,
    private readonly claude: Claude,
  ) {}

  async get(userId: string, jobId: string): Promise<CoverLetterWithChanges> {
    const job = await this.findOwnJob(userId, jobId);
    return this.withChanges(await this.findLetter(userId, jobId), job, await this.cvContent(userId));
  }

  /** Has Claude write the job's letter, and replaces the previous one, edits included (decision 070). */
  async generate(
    userId: string,
    jobId: string,
    { language, note: rawNote }: GenerateCoverLetterDto,
  ): Promise<CoverLetterWithChanges> {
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
    const note = rawNote || null;
    const analysis = await this.analyses.findOneBy({ jobId, userId });

    let result;
    try {
      result = await this.claude.generate({
        schema: coverLetterModelSchema,
        system: COVER_LETTER_SYSTEM_PROMPT,
        user: coverLetterUserMessage({
          company: job.company,
          title: job.title,
          description,
          requirements: analysis?.requirements ?? null,
          cv,
          note,
          language,
        }),
      });
    } catch (error) {
      throw error instanceof ClaudeError ? failure(error.failure) : error;
    }
    // The flatter answer the model wrote, held to the full schema: links must be http or https, and so on.
    const output = coverLetterOutputSchema.safeParse(fromModelOutput(result.output));
    if (!output.success) {
      throw failure('invalid');
    }
    const now = new Date();
    await this.letters.upsert(
      {
        jobId,
        userId,
        ...output.data,
        language,
        note,
        edited: false,
        model: result.model,
        cvHash: hash(cv),
        descriptionHash: hash(description),
        // Generating again makes a new letter: it was made now.
        createdAt: now,
        updatedAt: now,
      },
      ['jobId'],
    );
    return this.get(userId, jobId);
  }

  /** Saves the user's edits, already held to the schema, and marks the letter as edited. */
  async edit(userId: string, jobId: string, { content }: EditCoverLetterDto): Promise<CoverLetterWithChanges> {
    await this.findOwnJob(userId, jobId);
    const letter = await this.findLetter(userId, jobId);
    letter.content = content;
    letter.edited = true;
    await this.letters.save(letter);
    return this.get(userId, jobId);
  }

  private async findOwnJob(userId: string, jobId: string): Promise<Job> {
    const job = await this.jobs.findOneBy({ id: jobId, userId });
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    return job;
  }

  private async findLetter(userId: string, jobId: string): Promise<CoverLetter> {
    const letter = await this.letters.findOneBy({ jobId, userId });
    if (!letter) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'cover_letter_not_found',
        message: 'Cover letter not found',
      });
    }
    return letter;
  }

  /** The user's CV as Claude reads it: trimmed, empty when there is none. */
  private async cvContent(userId: string): Promise<string> {
    return (await this.cv.get(userId))?.content.trim() ?? '';
  }

  private withChanges(letter: CoverLetter, job: Job, cv: string): CoverLetterWithChanges {
    return {
      letter,
      cvChanged: hash(cv) !== letter.cvHash,
      descriptionChanged: hash(job.description?.trim() ?? '') !== letter.descriptionHash,
    };
  }
}

/** The HTTP answer for each reason a letter could not be written (docs/design/v0.10-cover-letters.md). */
function failure(reason: ClaudeFailure) {
  switch (reason) {
    case 'not_configured':
      return new ServiceUnavailableException({
        statusCode: 503,
        error: 'ai_not_configured',
        message: 'Set ANTHROPIC_API_KEY to turn on AI features',
      });
    case 'refused':
      return new BadGatewayException({ statusCode: 502, error: 'cover_letter_refused', message: 'The model declined' });
    case 'invalid':
      return new BadGatewayException({
        statusCode: 502,
        error: 'cover_letter_invalid',
        message: 'The model answered something that is not a valid letter',
      });
    case 'failed':
      return new BadGatewayException({
        statusCode: 502,
        error: 'cover_letter_failed',
        message: 'The Claude API failed; try again',
      });
  }
}
