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
import { CvService } from '../cv/cv.service.js';
import { Job } from '../jobs/job.entity.js';
import { analysisOutputSchema } from './analysis-output.schema.js';
import { ANALYSIS_SYSTEM_PROMPT, analysisUserMessage } from './analysis.prompt.js';
import type { RunAnalysisDto } from './analysis.schemas.js';
import { JobAnalysis } from './job-analysis.entity.js';

/** SHA-256 of a text, to tell later whether it changed without keeping a copy. */
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** An analysis with whether the CV or the description changed since it ran. */
export interface AnalysisWithChanges {
  analysis: JobAnalysis;
  cvChanged: boolean;
  descriptionChanged: boolean;
}

/**
 * The analysis of the user's jobs (docs/design/v0.6-ai-analysis.md). A job is always looked up by the user's own id
 * first: another user's job is "not found", and so is its analysis.
 */
@Injectable()
export class AnalysisService {
  constructor(
    @InjectRepository(JobAnalysis) private readonly analyses: Repository<JobAnalysis>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    private readonly cv: CvService,
    private readonly claude: Claude,
  ) {}

  async get(userId: string, jobId: string): Promise<AnalysisWithChanges> {
    const job = await this.findOwnJob(userId, jobId);
    const analysis = await this.analyses.findOneBy({ jobId, userId });
    if (!analysis) {
      throw new NotFoundException({ statusCode: 404, error: 'analysis_not_found', message: 'Analysis not found' });
    }
    return this.withChanges(analysis, job, await this.cvContent(userId));
  }

  /** Analyzes the job's description against the user's CV, and replaces the previous analysis (decision 046). */
  async run(userId: string, jobId: string, { language }: RunAnalysisDto): Promise<AnalysisWithChanges> {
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

    let result;
    try {
      result = await this.claude.generate({
        schema: analysisOutputSchema,
        system: ANALYSIS_SYSTEM_PROMPT,
        user: analysisUserMessage({ company: job.company, title: job.title, description, cv, language }),
      });
    } catch (error) {
      throw error instanceof ClaudeError ? failure(error.failure) : error;
    }
    const { output, model } = result;
    await this.analyses.upsert(
      {
        jobId,
        userId,
        ...output,
        language,
        model,
        cvHash: hash(cv),
        descriptionHash: hash(description),
        // Replacing an analysis makes a new one: it ran now.
        createdAt: new Date(),
      },
      ['jobId'],
    );
    return this.get(userId, jobId);
  }

  private async findOwnJob(userId: string, jobId: string): Promise<Job> {
    const job = await this.jobs.findOneBy({ id: jobId, userId });
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    return job;
  }

  /** The user's CV as the analysis reads it: trimmed, empty when there is none. */
  private async cvContent(userId: string): Promise<string> {
    return (await this.cv.get(userId))?.content.trim() ?? '';
  }

  private withChanges(analysis: JobAnalysis, job: Job, cv: string): AnalysisWithChanges {
    return {
      analysis,
      cvChanged: hash(cv) !== analysis.cvHash,
      descriptionChanged: hash(job.description?.trim() ?? '') !== analysis.descriptionHash,
    };
  }
}

/** The HTTP answer for each reason an analysis could not be made (docs/design/v0.6-ai-analysis.md). */
function failure(reason: ClaudeFailure) {
  switch (reason) {
    case 'not_configured':
      return new ServiceUnavailableException({
        statusCode: 503,
        error: 'ai_not_configured',
        message: 'Set ANTHROPIC_API_KEY to turn on AI analysis',
      });
    case 'refused':
      return new BadGatewayException({ statusCode: 502, error: 'analysis_refused', message: 'The model declined' });
    case 'invalid':
      return new BadGatewayException({
        statusCode: 502,
        error: 'analysis_invalid',
        message: 'The model answered something that is not a valid analysis',
      });
    case 'failed':
      return new BadGatewayException({
        statusCode: 502,
        error: 'analysis_failed',
        message: 'The Claude API failed; try again',
      });
  }
}
