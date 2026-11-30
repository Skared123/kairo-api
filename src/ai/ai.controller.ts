import { Can } from '@nestjs/authorization';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Claude } from './claude.service.js';

export const aiStatusSchema = z.object({
  /** Whether ANTHROPIC_API_KEY is set, so AI features can run. */
  configured: z.boolean(),
});
export type AiStatusResponse = z.infer<typeof aiStatusSchema>;

/** Whether AI features are on, so the web app can explain before the user tries (decision 049). */
@ApiTags('analysis')
@Can.Anyone()
@Controller('ai')
export class AiController {
  constructor(private readonly claude: Claude) {}

  @Get('status')
  @ApiOkResponse({ standardSchema: aiStatusSchema })
  status(): AiStatusResponse {
    return { configured: this.claude.isConfigured() };
  }
}
