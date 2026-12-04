import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  accountActivitySchema,
  toAccountEventResponse,
  type AccountEventResponse,
} from './account-activity.schemas.js';
import { AccountActivityService } from './account-activity.service.js';

/**
 * The signed-in user's password resets and changes (decision 055). Any account, for its own activity only: there is
 * no route to anyone else's, the admin's included.
 */
@ApiTags('account')
@Can.Anyone()
@Controller('account/activity')
export class AccountActivityController {
  constructor(private readonly activity: AccountActivityService) {}

  @Get()
  @ApiOkResponse({ standardSchema: accountActivitySchema })
  async list(@CurrentUser('id') userId: string): Promise<AccountEventResponse[]> {
    return (await this.activity.list(userId)).map(toAccountEventResponse);
  }

  /** Dismisses the notice of the user's unseen resets. The events themselves stay. */
  @Post('seen')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async markResetsSeen(@CurrentUser('id') userId: string): Promise<void> {
    await this.activity.markResetsSeen(userId);
  }
}
