import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { RadarSettings } from './radar-settings.entity.js';
import type { SaveSettingsDto } from './radar.schemas.js';

/** The user's Radar filter (decision 060). Always read and written by the user's own id. */
@Injectable()
export class RadarSettingsService {
  constructor(@InjectRepository(RadarSettings) private readonly settings: Repository<RadarSettings>) {}

  /** The user's settings, or null before the first save or check. */
  get(userId: string): Promise<RadarSettings | null> {
    return this.settings.findOneBy({ userId });
  }

  /** Replaces the filter; the first save creates the row. When the last check ran is kept. */
  async save(userId: string, filter: SaveSettingsDto): Promise<RadarSettings> {
    await this.settings.upsert({ userId, ...filter }, ['userId']);
    return (await this.get(userId))!;
  }
}
