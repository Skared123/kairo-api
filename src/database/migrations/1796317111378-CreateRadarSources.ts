import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRadarSources1796317111378 implements MigrationInterface {
  name = 'CreateRadarSources1796317111378';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."board_provider" AS ENUM('greenhouse', 'lever', 'ashby')`);
    await queryRunner.query(
      `CREATE TYPE "public"."board_error" AS ENUM('board_not_found', 'board_unreachable', 'board_invalid')`,
    );
    await queryRunner.query(
      `CREATE TABLE "radar_sources" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "provider" "public"."board_provider" NOT NULL, "board" text NOT NULL, "company" text NOT NULL, "last_checked_at" TIMESTAMP WITH TIME ZONE, "last_error" "public"."board_error", "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "radar_sources_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "radar_sources_user_id_provider_board_key" ON "radar_sources" ("user_id", "provider", "board")`,
    );
    await queryRunner.query(
      `ALTER TABLE "radar_sources" ADD CONSTRAINT "radar_sources_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "radar_settings" ("user_id" uuid NOT NULL, "include_keywords" text array NOT NULL DEFAULT '{}', "exclude_keywords" text array NOT NULL DEFAULT '{}', "remote_only" boolean NOT NULL DEFAULT false, "last_run_at" TIMESTAMP WITH TIME ZONE, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "radar_settings_pkey" PRIMARY KEY ("user_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "radar_settings" ADD CONSTRAINT "radar_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "radar_settings" DROP CONSTRAINT "radar_settings_user_id_fkey"`);
    await queryRunner.query(`DROP TABLE "radar_settings"`);
    await queryRunner.query(`ALTER TABLE "radar_sources" DROP CONSTRAINT "radar_sources_user_id_fkey"`);
    await queryRunner.query(`DROP INDEX "public"."radar_sources_user_id_provider_board_key"`);
    await queryRunner.query(`DROP TABLE "radar_sources"`);
    await queryRunner.query(`DROP TYPE "public"."board_error"`);
    await queryRunner.query(`DROP TYPE "public"."board_provider"`);
  }
}
