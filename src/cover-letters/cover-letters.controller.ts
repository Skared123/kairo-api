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
  coverLetterSchema,
  editCoverLetterSchema,
  generateCoverLetterSchema,
  toCoverLetterResponse,
  type CoverLetterResponse,
  type EditCoverLetterDto,
  type GenerateCoverLetterDto,
} from './cover-letters.schemas.js';
import { CoverLettersService, type CoverLetterWithChanges } from './cover-letters.service.js';

const respond = ({ letter, ...changed }: CoverLetterWithChanges) => toCoverLetterResponse(letter, changed);

/**
 * The cover letter for each of the signed-in user's jobs (decisions 067 to 070). Any account, for its own jobs only:
 * another user's job answers 404, never 403.
 */
@ApiTags('cover-letters')
@Can.Anyone()
@Controller('jobs/:jobId/cover-letter')
export class CoverLettersController {
  constructor(private readonly letters: CoverLettersService) {}

  @Get()
  @ApiOkResponse({ standardSchema: coverLetterSchema })
  @ApiNotFoundResponse({ description: 'Job not found, or cover_letter_not_found before the first generation' })
  async get(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ): Promise<CoverLetterResponse> {
    return respond(await this.letters.get(userId, jobId));
  }

  /** Writes it, which can take a minute, and replaces the previous one, edits included. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: coverLetterSchema })
  @ApiBadRequestResponse({ description: 'cv_missing, description_missing, or invalid fields' })
  @ApiNotFoundResponse({ description: 'Job not found' })
  @ApiServiceUnavailableResponse({ description: 'ai_not_configured: ANTHROPIC_API_KEY is not set' })
  @ApiBadGatewayResponse({ description: 'cover_letter_refused, cover_letter_invalid or cover_letter_failed' })
  async generate(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: generateCoverLetterSchema }) body: GenerateCoverLetterDto,
  ): Promise<CoverLetterResponse> {
    return respond(await this.letters.generate(userId, jobId, body));
  }

  /** Saves the user's edits: the whole content, held to the same schema as the model's answer. */
  @Patch()
  @ApiOkResponse({ standardSchema: coverLetterSchema })
  @ApiBadRequestResponse({ description: 'Content that does not pass the schema' })
  @ApiNotFoundResponse({ description: 'Job not found, or cover_letter_not_found' })
  async edit(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: editCoverLetterSchema }) body: EditCoverLetterDto,
  ): Promise<CoverLetterResponse> {
    return respond(await this.letters.edit(userId, jobId, body));
  }
}
