import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserIsDemo1796167590966 implements MigrationInterface {
  name = 'AddUserIsDemo1796167590966';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "is_demo" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "is_demo"`);
  }
}
