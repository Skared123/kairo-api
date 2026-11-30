import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CvController } from './cv.controller.js';
import { CvService } from './cv.service.js';
import { UserCv } from './user-cv.entity.js';

/** v0.6: the user's CV, which the analysis compares with each posting (docs/design/v0.6-ai-analysis.md). */
@Module({
  imports: [TypeOrmModule.forFeature([UserCv])],
  controllers: [CvController],
  providers: [CvService],
  exports: [CvService],
})
export class CvModule {}
