import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JobContact } from '../contacts/job-contact.entity.js';
import { Job } from '../jobs/job.entity.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { InterviewContact } from './interview-contact.entity.js';
import { Interview } from './interview.entity.js';
import { InterviewsController } from './interviews.controller.js';
import { InterviewsService } from './interviews.service.js';

/** v0.12: the interviews of each job (docs/design/v0.12-interviews.md). */
@Module({
  imports: [TypeOrmModule.forFeature([Interview, InterviewContact, Job, JobContact]), JobsModule],
  controllers: [InterviewsController],
  providers: [InterviewsService],
})
export class InterviewsModule {}
