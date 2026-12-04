import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInterviews1796428422821 implements MigrationInterface {
  name = 'CreateInterviews1796428422821';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."interview_kind" AS ENUM('screening', 'technical', 'behavioral', 'team', 'final', 'other')`,
    );
    await queryRunner.query(`CREATE TYPE "public"."interview_format" AS ENUM('video', 'phone', 'in_person')`);
    await queryRunner.query(
      `CREATE TABLE "interviews" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "job_id" uuid NOT NULL, "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL, "duration_minutes" integer, "kind" "public"."interview_kind" NOT NULL, "format" "public"."interview_format" NOT NULL, "location" text, "notes" text, "debrief" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "interviews_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "interviews_job_id_idx" ON "interviews"  ("job_id") `);
    await queryRunner.query(
      `CREATE INDEX "interviews_user_id_starts_at_idx" ON "interviews"  ("user_id", "starts_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "interview_contacts" ("interview_id" uuid NOT NULL, "contact_id" uuid NOT NULL, CONSTRAINT "interview_contacts_pkey" PRIMARY KEY ("interview_id", "contact_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "interview_contacts_contact_id_idx" ON "interview_contacts"  ("contact_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "interviews" ADD CONSTRAINT "interviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "interviews" ADD CONSTRAINT "interviews_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "interview_contacts" ADD CONSTRAINT "interview_contacts_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "interview_contacts" ADD CONSTRAINT "interview_contacts_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "interview_contacts" DROP CONSTRAINT "interview_contacts_contact_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "interview_contacts" DROP CONSTRAINT "interview_contacts_interview_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "interviews" DROP CONSTRAINT "interviews_job_id_fkey"`);
    await queryRunner.query(`ALTER TABLE "interviews" DROP CONSTRAINT "interviews_user_id_fkey"`);
    await queryRunner.query(`DROP INDEX "public"."interview_contacts_contact_id_idx"`);
    await queryRunner.query(`DROP TABLE "interview_contacts"`);
    await queryRunner.query(`DROP INDEX "public"."interviews_user_id_starts_at_idx"`);
    await queryRunner.query(`DROP INDEX "public"."interviews_job_id_idx"`);
    await queryRunner.query(`DROP TABLE "interviews"`);
    await queryRunner.query(`DROP TYPE "public"."interview_format"`);
    await queryRunner.query(`DROP TYPE "public"."interview_kind"`);
  }
}
