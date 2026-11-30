import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module.js';
import { CvModule } from '../cv/cv.module.js';
import { Job } from '../jobs/job.entity.js';
import { AnalysisController } from './analysis.controller.js';
import { AnalysisService } from './analysis.service.js';
import { JobAnalysis } from './job-analysis.entity.js';

/** v0.6 AI analysis: a job's posting against the user's CV, by Claude (docs/design/v0.6-ai-analysis.md). */
@Module({
  imports: [TypeOrmModule.forFeature([JobAnalysis, Job]), CvModule, AiModule],
  controllers: [AnalysisController],
  providers: [AnalysisService],
})
export class AnalysisModule {}
