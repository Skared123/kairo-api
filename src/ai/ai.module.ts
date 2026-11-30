import { Module } from '@nestjs/common';
import { AiController } from './ai.controller.js';
import { Claude } from './claude.service.js';

/** The call to Claude every AI feature shares, and whether it is on (decision 049). */
@Module({
  controllers: [AiController],
  providers: [Claude],
  exports: [Claude],
})
export class AiModule {}
