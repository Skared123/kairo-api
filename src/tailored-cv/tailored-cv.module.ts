import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module.js';
import { JobAnalysis } from '../analysis/job-analysis.entity.js';
import { CvModule } from '../cv/cv.module.js';
import { Job } from '../jobs/job.entity.js';
import { TailoredCvController } from './tailored-cv.controller.js';
import { TailoredCv } from './tailored-cv.entity.js';
import { TailoredCvService } from './tailored-cv.service.js';

/** v0.7: the CV tailored to each job, in the Harvard format, by Claude (docs/design/v0.7-tailored-cv.md). */
@Module({
  imports: [TypeOrmModule.forFeature([TailoredCv, Job, JobAnalysis]), CvModule, AiModule],
  controllers: [TailoredCvController],
  providers: [TailoredCvService],
})
export class TailoredCvModule {}
