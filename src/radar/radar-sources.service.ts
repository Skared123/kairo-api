import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { isUniqueViolation } from '../database/postgres-errors.js';
import { BoardError, JobBoards } from './boards/job-boards.js';
import { parseBoardUrl } from './boards/parse-board-url.js';
import { RadarSource } from './radar-source.entity.js';
import { MAX_RADAR_SOURCES, type AddSourceDto, type RenameSourceDto } from './radar.schemas.js';

/**
 * The companies the user's Radar watches (decision 058). Always by the user's own id: another user's company is "not
 * found".
 */
@Injectable()
export class RadarSourcesService {
  constructor(
    @InjectRepository(RadarSource) private readonly sources: Repository<RadarSource>,
    private readonly boards: JobBoards,
  ) {}

  /** By name, ignoring case: "globex" sits between "Acme" and "Initech". */
  list(userId: string): Promise<RadarSource[]> {
    return this.sources
      .createQueryBuilder('source')
      .where('source.userId = :userId', { userId })
      .orderBy('LOWER(source.company)', 'ASC')
      .addOrderBy('source.createdAt', 'ASC')
      .getMany();
  }

  /**
   * Adds a company from its careers page URL. The board is fetched once first, so a typo or a company that left the
   * provider is caught now, not at the first check.
   */
  async add(userId: string, { url, company }: AddSourceDto): Promise<RadarSource> {
    const ref = parseBoardUrl(url);
    if (!ref) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'radar_url_unsupported',
        message: 'Paste a careers page on Greenhouse, Lever or Ashby',
      });
    }
    if (await this.sources.existsBy({ userId, ...ref })) {
      throw sourceExists();
    }
    if ((await this.sources.countBy({ userId })) >= MAX_RADAR_SOURCES) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'radar_source_limit',
        message: `The Radar watches up to ${MAX_RADAR_SOURCES} companies`,
      });
    }

    try {
      await this.boards.fetch(ref.provider, ref.board);
    } catch (error) {
      throw error instanceof BoardError ? boardException(error) : error;
    }

    try {
      return await this.sources.save(this.sources.create({ userId, ...ref, company: company ?? ref.board }));
    } catch (error) {
      // Added meanwhile, from another tab.
      if (isUniqueViolation(error)) {
        throw sourceExists();
      }
      throw error;
    }
  }

  async rename(userId: string, id: string, { company }: RenameSourceDto): Promise<RadarSource> {
    const source = await this.findOne(userId, id);
    source.company = company;
    return this.sources.save(source);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { affected } = await this.sources.delete({ id, userId });
    if (!affected) {
      throw sourceNotFound();
    }
  }

  private async findOne(userId: string, id: string): Promise<RadarSource> {
    const source = await this.sources.findOneBy({ id, userId });
    if (!source) {
      throw sourceNotFound();
    }
    return source;
  }
}

function sourceNotFound(): NotFoundException {
  return new NotFoundException({ statusCode: 404, error: 'radar_source_not_found', message: 'Company not found' });
}

function sourceExists(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'radar_source_exists',
    message: 'The Radar already watches this company',
  });
}

/** What a failed board check answers when a company is added. */
function boardException({ reason }: BoardError): UnprocessableEntityException | BadGatewayException {
  switch (reason) {
    case 'board_not_found':
      return new UnprocessableEntityException({
        statusCode: 422,
        error: 'radar_board_not_found',
        message: 'No job board with that name on that provider',
      });
    case 'board_unreachable':
      return new BadGatewayException({
        statusCode: 502,
        error: 'radar_board_unreachable',
        message: 'The job board did not answer; try again later',
      });
    case 'board_invalid':
      return new BadGatewayException({
        statusCode: 502,
        error: 'radar_board_invalid',
        message: 'The job board answered something Kairo cannot read',
      });
  }
}
