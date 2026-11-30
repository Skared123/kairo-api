import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { cvSchema, saveCvSchema, toCvResponse, type CvResponse, type SaveCvDto } from './cv.schemas.js';
import { CvService } from './cv.service.js';

/** The signed-in user's CV (decision 045). Any account, for its own CV only: there is no route to anyone else's. */
@ApiTags('cv')
@Can.Anyone()
@Controller('cv')
export class CvController {
  constructor(private readonly cv: CvService) {}

  @Get()
  @ApiOkResponse({ standardSchema: cvSchema })
  async get(@CurrentUser('id') userId: string): Promise<CvResponse> {
    return toCvResponse(await this.cv.get(userId));
  }

  @Put()
  @ApiOkResponse({ standardSchema: cvSchema })
  @ApiBadRequestResponse({ description: 'A CV longer than 50,000 characters, or invalid fields' })
  async save(@CurrentUser('id') userId: string, @Body({ schema: saveCvSchema }) body: SaveCvDto): Promise<CvResponse> {
    return toCvResponse(await this.cv.save(userId, body));
  }
}
