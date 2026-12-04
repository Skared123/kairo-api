import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLeverEuProvider1796349429842 implements MigrationInterface {
  name = 'AddLeverEuProvider1796349429842';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."board_provider" ADD VALUE 'lever_eu' AFTER 'lever'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL cannot drop an enum value: the type is rebuilt without it. A company cannot stay on a provider that
    // no longer exists, so the EU companies go, with their postings in the inbox (ON DELETE CASCADE).
    await queryRunner.query(`DELETE FROM "radar_sources" WHERE "provider" = 'lever_eu'`);
    await queryRunner.query(`CREATE TYPE "public"."board_provider_old" AS ENUM('greenhouse', 'lever', 'ashby')`);
    await queryRunner.query(
      `ALTER TABLE "radar_sources" ALTER COLUMN "provider" TYPE "public"."board_provider_old" USING "provider"::"text"::"public"."board_provider_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."board_provider"`);
    await queryRunner.query(`ALTER TYPE "public"."board_provider_old" RENAME TO "board_provider"`);
  }
}
