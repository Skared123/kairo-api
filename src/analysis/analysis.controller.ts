import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  aiStatusSchema,
  analysisSchema,
  runAnalysisSchema,
  toAnalysisResponse,
  type AiStatusResponse,
  type AnalysisResponse,
  type RunAnalysisDto,
} from './analysis.schemas.js';
import { AnalysisService } from './analysis.service.js';
import { ClaudeAnalyzer } from './claude-analyzer.js';

/**
 * The analysis of the signed-in user's jobs (decisions 046 to 049). Any account, for its own jobs only: another
 * user's job answers 404, never 403.
 */
@ApiTags('analysis')
@Can.Anyone()
@Controller('jobs/:jobId/analysis')
export class AnalysisController {
  constructor(private readonly analysis: AnalysisService) {}

  @Get()
  @ApiOkResponse({ standardSchema: analysisSchema })
  @ApiNotFoundResponse({ description: 'Job not found, or analysis_not_found before the first run' })
  async get(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ): Promise<AnalysisResponse> {
    const { analysis, ...changed } = await this.analysis.get(userId, jobId);
    return toAnalysisResponse(analysis, changed);
  }

  /** Runs the analysis, which can take a minute, and replaces the previous one (decision 048). */
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: analysisSchema })
  @ApiBadRequestResponse({ description: 'cv_missing, description_missing, or invalid fields' })
  @ApiNotFoundResponse({ description: 'Job not found' })
  @ApiServiceUnavailableResponse({ description: 'ai_not_configured: ANTHROPIC_API_KEY is not set' })
  @ApiBadGatewayResponse({ description: 'analysis_refused, analysis_invalid or analysis_failed' })
  async run(
    @CurrentUser('id') userId: string,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: runAnalysisSchema }) body: RunAnalysisDto,
  ): Promise<AnalysisResponse> {
    const { analysis, ...changed } = await this.analysis.run(userId, jobId, body);
    return toAnalysisResponse(analysis, changed);
  }
}

/** Whether AI analysis is on, so the web app can explain before the user tries (decision 049). */
@ApiTags('analysis')
@Can.Anyone()
@Controller('ai')
export class AiController {
  constructor(private readonly analyzer: ClaudeAnalyzer) {}

  @Get('status')
  @ApiOkResponse({ standardSchema: aiStatusSchema })
  status(): AiStatusResponse {
    return { configured: this.analyzer.isConfigured() };
  }
}
