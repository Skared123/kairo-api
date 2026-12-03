import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JobsModule } from '../jobs/jobs.module.js';
import { JobBoards } from './boards/job-boards.js';
import { RadarCheckService } from './radar-check.service.js';
import { RadarPosting } from './radar-posting.entity.js';
import { RadarPostingsService } from './radar-postings.service.js';
import { RadarScheduler } from './radar-scheduler.js';
import { RadarSettings } from './radar-settings.entity.js';
import { RadarSettingsService } from './radar-settings.service.js';
import { RadarSource } from './radar-source.entity.js';
import { RadarSourcesService } from './radar-sources.service.js';
import { RadarController } from './radar.controller.js';

/** v0.8: the Radar over the target companies' public job boards (docs/design/v0.8-radar.md). */
@Module({
  imports: [TypeOrmModule.forFeature([RadarSource, RadarSettings, RadarPosting]), JobsModule],
  controllers: [RadarController],
  providers: [
    JobBoards,
    RadarSourcesService,
    RadarSettingsService,
    RadarCheckService,
    RadarPostingsService,
    RadarScheduler,
  ],
  exports: [JobBoards, RadarCheckService],
})
export class RadarModule {}
