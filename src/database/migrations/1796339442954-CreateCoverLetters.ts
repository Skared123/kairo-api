import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCoverLetters1796339442954 implements MigrationInterface {
  name = 'CreateCoverLetters1796339442954';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cover_letters" ("job_id" uuid NOT NULL, "user_id" uuid NOT NULL, "language" "public"."tailored_cv_language" NOT NULL, "note" text, "content" jsonb NOT NULL, "evidence" jsonb NOT NULL, "edited" boolean NOT NULL DEFAULT false, "model" text NOT NULL, "cv_hash" text NOT NULL, "description_hash" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "cover_letters_pkey" PRIMARY KEY ("job_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cover_letters" DROP CONSTRAINT "cover_letters_user_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "cover_letters" DROP CONSTRAINT "cover_letters_job_id_fkey"`);
    await queryRunner.query(`DROP TABLE "cover_letters"`);
  }
}
