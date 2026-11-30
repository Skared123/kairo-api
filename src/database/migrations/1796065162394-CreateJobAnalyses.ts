import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateJobAnalyses1796065162394 implements MigrationInterface {
  name = 'CreateJobAnalyses1796065162394';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."job_fit" AS ENUM('high', 'medium', 'low')`);
    await queryRunner.query(`CREATE TYPE "public"."analysis_language" AS ENUM('es', 'en')`);
    await queryRunner.query(
      `CREATE TABLE "job_analyses" ("job_id" uuid NOT NULL, "user_id" uuid NOT NULL, "fit" "public"."job_fit" NOT NULL, "fit_reason" text NOT NULL, "requirements" jsonb NOT NULL, "prep_topics" jsonb NOT NULL, "language" "public"."analysis_language" NOT NULL, "model" text NOT NULL, "cv_hash" text NOT NULL, "description_hash" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "job_analyses_pkey" PRIMARY KEY ("job_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "job_analyses" DROP CONSTRAINT "job_analyses_user_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "job_analyses" DROP CONSTRAINT "job_analyses_job_id_fkey"`);
    await queryRunner.query(`DROP TABLE "job_analyses"`);
    await queryRunner.query(`DROP TYPE "public"."analysis_language"`);
    await queryRunner.query(`DROP TYPE "public"."job_fit"`);
  }
}
