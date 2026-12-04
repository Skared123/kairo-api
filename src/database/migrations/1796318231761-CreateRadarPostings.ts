import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRadarPostings1796318231761 implements MigrationInterface {
  name = 'CreateRadarPostings1796318231761';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."job_source" ADD VALUE 'radar'`);
    await queryRunner.query(`CREATE TYPE "public"."radar_posting_status" AS ENUM('new', 'added', 'dismissed')`);
    await queryRunner.query(
      `CREATE TABLE "radar_postings" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "source_id" uuid NOT NULL, "external_id" text NOT NULL, "title" text NOT NULL, "url" text, "location" text, "remote" boolean, "team" text, "description" text, "published_at" TIMESTAMP WITH TIME ZONE, "status" "public"."radar_posting_status" NOT NULL DEFAULT 'new', "job_id" uuid, "first_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "closed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "radar_postings_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "radar_postings_user_id_status_idx" ON "radar_postings" ("user_id", "status")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "radar_postings_source_id_external_id_key" ON "radar_postings" ("source_id", "external_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "radar_postings" ADD CONSTRAINT "radar_postings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radar_postings" ADD CONSTRAINT "radar_postings_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radar_postings" ADD CONSTRAINT "radar_postings_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "radar_postings" DROP CONSTRAINT "radar_postings_job_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "radar_postings" DROP CONSTRAINT "radar_postings_source_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "radar_postings" DROP CONSTRAINT "radar_postings_user_id_fkey"`);
    await queryRunner.query(`DROP INDEX "public"."radar_postings_source_id_external_id_key"`);
    await queryRunner.query(`DROP INDEX "public"."radar_postings_user_id_status_idx"`);
    await queryRunner.query(`DROP TABLE "radar_postings"`);
    await queryRunner.query(`DROP TYPE "public"."radar_posting_status"`);
    // PostgreSQL cannot drop an enum value: the type is rebuilt without it, and the Radar's jobs become "other".
    await queryRunner.query(`UPDATE "jobs" SET "source" = 'other' WHERE "source" = 'radar'`);
    await queryRunner.query(
      `CREATE TYPE "public"."job_source_old" AS ENUM('linkedin', 'referral', 'company_site', 'job_board', 'recruiter', 'other')`,
    );
    await queryRunner.query(
      `ALTER TABLE "jobs" ALTER COLUMN "source" TYPE "public"."job_source_old" USING "source"::"text"::"public"."job_source_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."job_source"`);
    await queryRunner.query(`ALTER TYPE "public"."job_source_old" RENAME TO "job_source"`);
  }
}
