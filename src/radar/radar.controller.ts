import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CriteriaService } from '../jobs/criteria.service.js';
import { createdJobSchema, toJobResponse, toPossibleDuplicate, type CreatedJobResponse } from '../jobs/jobs.schemas.js';
import { JobsService } from '../jobs/jobs.service.js';
import { RadarCheckService, type CheckSummary } from './radar-check.service.js';
import { RadarPostingsService } from './radar-postings.service.js';
import { RadarSettingsService } from './radar-settings.service.js';
import { RadarSourcesService } from './radar-sources.service.js';
import {
  addSourceSchema,
  checkSummarySchema,
  listPostingsQuerySchema,
  postingSchema,
  renameSourceSchema,
  saveSettingsSchema,
  settingsSchema,
  sourceSchema,
  toPostingResponse,
  toSettingsResponse,
  toSourceResponse,
  type AddSourceDto,
  type ListPostingsQuery,
  type PostingResponse,
  type RenameSourceDto,
  type SaveSettingsDto,
  type SettingsResponse,
  type SourceResponse,
} from './radar.schemas.js';

/**
 * The signed-in user's Radar: the companies it watches, its filter, the check and the inbox
 * (docs/design/v0.8-radar.md). Any account, for its own Radar only: another user's company or posting answers 404,
 * never 403.
 */
@ApiTags('radar')
@Can.Anyone()
@Controller('radar')
export class RadarController {
  constructor(
    private readonly sources: RadarSourcesService,
    private readonly settings: RadarSettingsService,
    private readonly checks: RadarCheckService,
    private readonly postings: RadarPostingsService,
    private readonly jobs: JobsService,
    private readonly criteria: CriteriaService,
  ) {}

  @Get('sources')
  @ApiOkResponse({ standardSchema: sourceSchema, isArray: true })
  async listSources(@CurrentUser('id') userId: string): Promise<SourceResponse[]> {
    return (await this.sources.list(userId)).map(toSourceResponse);
  }

  @Post('sources')
  @ApiCreatedResponse({ standardSchema: sourceSchema })
  @ApiBadRequestResponse({
    description: 'radar_url_unsupported: not a Greenhouse, Lever or Ashby careers page; radar_source_limit',
  })
  @ApiConflictResponse({ description: 'radar_source_exists: the Radar already watches this company' })
  @ApiUnprocessableEntityResponse({ description: 'radar_board_not_found: no job board with that name' })
  @ApiBadGatewayResponse({ description: 'radar_board_unreachable or radar_board_invalid: the board could not be read' })
  async addSource(
    @CurrentUser('id') userId: string,
    @Body({ schema: addSourceSchema }) body: AddSourceDto,
  ): Promise<SourceResponse> {
    return toSourceResponse(await this.sources.add(userId, body));
  }

  @Patch('sources/:id')
  @ApiOkResponse({ standardSchema: sourceSchema })
  @ApiNotFoundResponse({ description: 'radar_source_not_found' })
  async renameSource(
    @CurrentUser('id') userId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: renameSourceSchema }) body: RenameSourceDto,
  ): Promise<SourceResponse> {
    return toSourceResponse(await this.sources.rename(userId, id, body));
  }

  @Delete('sources/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'radar_source_not_found' })
  async removeSource(@CurrentUser('id') userId: string, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.sources.remove(userId, id);
  }

  @Get('settings')
  @ApiOkResponse({ standardSchema: settingsSchema })
  async getSettings(@CurrentUser('id') userId: string): Promise<SettingsResponse> {
    return toSettingsResponse(await this.settings.get(userId));
  }

  @Put('settings')
  @ApiOkResponse({ standardSchema: settingsSchema })
  @ApiBadRequestResponse({ description: 'Invalid fields' })
  async saveSettings(
    @CurrentUser('id') userId: string,
    @Body({ schema: saveSettingsSchema }) body: SaveSettingsDto,
  ): Promise<SettingsResponse> {
    return toSettingsResponse(await this.settings.save(userId, body));
  }

  /** Checks the user's companies now (decision 061), and answers what the check did. */
  @Post('check')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: checkSummarySchema })
  @ApiConflictResponse({ description: 'radar_check_running: a check of this user is already running' })
  async check(@CurrentUser('id') userId: string): Promise<CheckSummary> {
    const summary = await this.checks.check(userId);
    if (!summary) {
      throw new ConflictException({
        statusCode: 409,
        error: 'radar_check_running',
        message: 'A check is already running',
      });
    }
    return summary;
  }

  /** The inbox: new postings by default, newest first (decision 059). */
  @Get('postings')
  @ApiOkResponse({ standardSchema: postingSchema, isArray: true })
  async listPostings(
    @CurrentUser('id') userId: string,
    @Query({ schema: listPostingsQuerySchema }) { status }: ListPostingsQuery,
  ): Promise<PostingResponse[]> {
    return (await this.postings.list(userId, status)).map(({ posting, alreadyInJobs }) =>
      toPostingResponse(posting, alreadyInJobs),
    );
  }

  /** Adds the posting to the jobs, "to review", and answers the job with its possible duplicates, like POST /jobs. */
  @Post('postings/:id/add')
  @ApiCreatedResponse({ standardSchema: createdJobSchema })
  @ApiNotFoundResponse({ description: 'radar_posting_not_found' })
  @ApiConflictResponse({ description: 'radar_posting_added: already among the jobs' })
  async addPosting(
    @CurrentUser('id') userId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<CreatedJobResponse> {
    const job = await this.postings.add(userId, id);
    const [duplicates, criteria] = await Promise.all([
      this.jobs.findPossibleDuplicates(userId, job),
      this.criteria.get(userId),
    ]);
    return { ...toJobResponse(job, criteria), possibleDuplicates: duplicates.map(toPossibleDuplicate) };
  }

  @Post('postings/:id/dismiss')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'radar_posting_not_found' })
  @ApiConflictResponse({ description: 'radar_posting_added: already among the jobs' })
  async dismissPosting(@CurrentUser('id') userId: string, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.postings.dismiss(userId, id);
  }
}
