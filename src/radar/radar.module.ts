import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JobBoards } from './boards/job-boards.js';
import { RadarSettings } from './radar-settings.entity.js';
import { RadarSettingsService } from './radar-settings.service.js';
import { RadarSource } from './radar-source.entity.js';
import { RadarSourcesService } from './radar-sources.service.js';
import { RadarController } from './radar.controller.js';

/** v0.8: the Radar over the target companies' public job boards (docs/design/v0.8-radar.md). */
@Module({
  imports: [TypeOrmModule.forFeature([RadarSource, RadarSettings])],
  controllers: [RadarController],
  providers: [JobBoards, RadarSourcesService, RadarSettingsService],
  exports: [JobBoards],
})
export class RadarModule {}
