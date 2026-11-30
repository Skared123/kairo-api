import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  editTailoredCvSchema,
  generateTailoredCvSchema,
  tailoredCvSchema,
  toTailoredCvResponse,
  type EditTailoredCvDto,
  type GenerateTailoredCvDto,
  type TailoredCvResponse,
} from './tailored-cv.schemas.js';
import { TailoredCvService, type TailoredCvWithChanges } from './tailored-cv.service.js';

const respond = ({ tailoredCv, ...changed }: TailoredCvWithChanges) => toTailoredCvResponse(tailoredCv, changed);

/**
 * The CV tailored to each of the signed-in user's jobs (decisions 051 to 054). Any account, for its own jobs only:
 * another user's job answers 404, never 403.
 */
@ApiTags('tailored-cv')
@Can.Anyone()
@Controller('jobs/:jobId/tailored-cv')
export class TailoredCvController {
  constructor(private readonly tailoredCvs: TailoredCvService) {}

  @Get()
  @ApiOkResponse({ standardSchema: tailoredCvSchema })
  @ApiNotFoundResponse({ description: 'Job not found, or tailored_cv_not_found before the first generation' })
  async get(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ): Promise<TailoredCvResponse> {
    return respond(await this.tailoredCvs.get(userId, jobId));
  }

  /** Generates it, which can take a minute, and replaces the previous one, edits included. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: tailoredCvSchema })
  @ApiBadRequestResponse({ description: 'cv_missing, description_missing, or invalid fields' })
  @ApiNotFoundResponse({ description: 'Job not found' })
  @ApiServiceUnavailableResponse({ description: 'ai_not_configured: ANTHROPIC_API_KEY is not set' })
  @ApiBadGatewayResponse({ description: 'tailoring_refused, tailoring_invalid or tailoring_failed' })
  async generate(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: generateTailoredCvSchema }) body: GenerateTailoredCvDto,
  ): Promise<TailoredCvResponse> {
    return respond(await this.tailoredCvs.generate(userId, jobId, body));
  }

  /** Saves the user's edits: the whole content, held to the same schema as the model's answer. */
  @Patch()
  @ApiOkResponse({ standardSchema: tailoredCvSchema })
  @ApiBadRequestResponse({ description: 'Content that does not pass the schema' })
  @ApiNotFoundResponse({ description: 'Job not found, or tailored_cv_not_found' })
  async edit(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: editTailoredCvSchema }) body: EditTailoredCvDto,
  ): Promise<TailoredCvResponse> {
    return respond(await this.tailoredCvs.edit(userId, jobId, body));
  }
}
