import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { SaveCvDto } from './cv.schemas.js';
import { UserCv } from './user-cv.entity.js';

/** The current user's CV (decision 045). Always read and written by the user's own id, never by one from the URL. */
@Injectable()
export class CvService {
  constructor(@InjectRepository(UserCv) private readonly cvs: Repository<UserCv>) {}

  /** The user's CV, or null before the first save. */
  get(userId: string): Promise<UserCv | null> {
    return this.cvs.findOneBy({ userId });
  }

  /** Replaces the user's CV; the first save creates the row. */
  async save(userId: string, { content }: SaveCvDto): Promise<UserCv> {
    await this.cvs.upsert({ userId, content }, ['userId']);
    return (await this.get(userId))!;
  }
}
