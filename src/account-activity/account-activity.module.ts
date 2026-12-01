import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountActivityController } from './account-activity.controller.js';
import { AccountActivityService } from './account-activity.service.js';
import { AccountEvent } from './account-event.entity.js';

/** v0.7.1: the record of password resets and changes each user reads (docs/design/v0.7.1-small-items.md). */
@Module({
  imports: [TypeOrmModule.forFeature([AccountEvent])],
  controllers: [AccountActivityController],
  providers: [AccountActivityService],
})
export class AccountActivityModule {}
