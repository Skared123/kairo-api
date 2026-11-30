import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTailoredCvs1796071741399 implements MigrationInterface {
  name = 'CreateTailoredCvs1796071741399';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."tailored_cv_language" AS ENUM('es', 'en')`);
    await queryRunner.query(
      `CREATE TABLE "tailored_cvs" ("job_id" uuid NOT NULL, "user_id" uuid NOT NULL, "language" "public"."tailored_cv_language" NOT NULL, "content" jsonb NOT NULL, "changes" jsonb NOT NULL, "edited" boolean NOT NULL DEFAULT false, "model" text NOT NULL, "cv_hash" text NOT NULL, "description_hash" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "tailored_cvs_pkey" PRIMARY KEY ("job_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tailored_cvs" ADD CONSTRAINT "tailored_cvs_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tailored_cvs" ADD CONSTRAINT "tailored_cvs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tailored_cvs" DROP CONSTRAINT "tailored_cvs_user_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "tailored_cvs" DROP CONSTRAINT "tailored_cvs_job_id_fkey"`);
    await queryRunner.query(`DROP TABLE "tailored_cvs"`);
    await queryRunner.query(`DROP TYPE "public"."tailored_cv_language"`);
  }
}
