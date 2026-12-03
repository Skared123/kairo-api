import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Body,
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
import { RadarSettingsService } from './radar-settings.service.js';
import { RadarSourcesService } from './radar-sources.service.js';
import {
  addSourceSchema,
  renameSourceSchema,
  saveSettingsSchema,
  settingsSchema,
  sourceSchema,
  toSettingsResponse,
  toSourceResponse,
  type AddSourceDto,
  type RenameSourceDto,
  type SaveSettingsDto,
  type SettingsResponse,
  type SourceResponse,
} from './radar.schemas.js';

/**
 * The signed-in user's Radar: the companies it watches and its filter (docs/design/v0.8-radar.md). Any account, for
 * its own Radar only: another user's company answers 404, never 403.
 */
@ApiTags('radar')
@Can.Anyone()
@Controller('radar')
export class RadarController {
  constructor(
    private readonly sources: RadarSourcesService,
    private readonly settings: RadarSettingsService,
  ) {}

  @Get('sources')
  @ApiOkResponse({ standardSchema: sourceSchema, isArray: true })
  async listSources(@CurrentUser('id') userId: string): Promise<SourceResponse[]> {
    return (await this.sources.list(userId)).map(toSourceResponse);
  }

  @Post('sources')
  @ApiCreatedResponse({ standardSchema: sourceSchema })
  @ApiBadRequestResponse({ description: 'radar_url_unsupported: not a Greenhouse, Lever or Ashby careers page; radar_source_limit' })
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
}
