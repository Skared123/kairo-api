import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module.js';
import { JobAnalysis } from '../analysis/job-analysis.entity.js';
import { CvModule } from '../cv/cv.module.js';
import { Job } from '../jobs/job.entity.js';
import { CoverLetter } from './cover-letter.entity.js';
import { CoverLettersController } from './cover-letters.controller.js';
import { CoverLettersService } from './cover-letters.service.js';

/** v0.10: the cover letter for each job, written by Claude (docs/design/v0.10-cover-letters.md). */
@Module({
  imports: [TypeOrmModule.forFeature([CoverLetter, Job, JobAnalysis]), CvModule, AiModule],
  controllers: [CoverLettersController],
  providers: [CoverLettersService],
})
export class CoverLettersModule {}
