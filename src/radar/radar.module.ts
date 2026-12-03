import { Module } from '@nestjs/common';
import { JobBoards } from './boards/job-boards.js';

/** v0.8: the Radar over the target companies' public job boards (docs/design/v0.8-radar.md). */
@Module({
  providers: [JobBoards],
  exports: [JobBoards],
})
export class RadarModule {}
