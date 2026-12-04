import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  createInterviewSchema,
  interviewSchema,
  toInterviewResponse,
  updateInterviewSchema,
  type CreateInterviewDto,
  type InterviewResponse,
  type UpdateInterviewDto,
} from './interviews.schemas.js';
import { InterviewsService } from './interviews.service.js';

const CONTACT_REFUSED = 'Invalid fields, or a contact not linked to the job (contact_not_linked)';

/**
 * The interviews of the signed-in user's jobs (decisions 078 and 081). Any account, for its own jobs only: another
 * user's job or interview answers 404, never 403, and another user's contact is "not linked".
 */
@ApiTags('interviews')
@Can.Anyone()
@Controller()
export class InterviewsController {
  constructor(private readonly interviews: InterviewsService) {}

  @Get('jobs/:jobId/interviews')
  @ApiOkResponse({ standardSchema: interviewSchema, isArray: true })
  @ApiNotFoundResponse({ description: 'Job not found' })
  async list(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ): Promise<InterviewResponse[]> {
    return (await this.interviews.listForJob(userId, jobId)).map(toInterviewResponse);
  }

  @Post('jobs/:jobId/interviews')
  @ApiCreatedResponse({ standardSchema: interviewSchema })
  @ApiBadRequestResponse({ description: CONTACT_REFUSED })
  @ApiNotFoundResponse({ description: 'Job not found' })
  async create(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: createInterviewSchema }) body: CreateInterviewDto,
  ): Promise<InterviewResponse> {
    return toInterviewResponse(await this.interviews.create(userId, jobId, body));
  }

  /** Changes any field, the debrief included. `contactIds` replaces the list. */
  @Patch('interviews/:id')
  @ApiOkResponse({ standardSchema: interviewSchema })
  @ApiBadRequestResponse({ description: CONTACT_REFUSED })
  @ApiNotFoundResponse({ description: 'Interview not found' })
  async update(
    @CurrentUser('id') userId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: updateInterviewSchema }) body: UpdateInterviewDto,
  ): Promise<InterviewResponse> {
    return toInterviewResponse(await this.interviews.update(userId, id, body));
  }

  @Delete('interviews/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Interview not found' })
  async remove(@CurrentUser('id') userId: string, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.interviews.remove(userId, id);
  }
}
