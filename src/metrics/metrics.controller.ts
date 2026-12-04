import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { metricsQuerySchema, metricsSchema, type MetricsQuery, type MetricsResponse } from './metrics.schemas.js';
import { MetricsService } from './metrics.service.js';

/** The signed-in user's metrics (docs/design/v0.9-metrics.md). Any account, about its own jobs only. */
@ApiTags('metrics')
@Can.Anyone()
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: metricsSchema })
  @ApiBadRequestResponse({ description: 'weeks other than 4, 12 or 26, or a missing or unknown time zone' })
  get(
    @CurrentUser('id') userId: string,
    @Query({ schema: metricsQuerySchema }) query: MetricsQuery,
  ): Promise<MetricsResponse> {
    return this.metrics.metrics(userId, query);
  }
}
