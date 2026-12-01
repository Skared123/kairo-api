import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAccountEvents1796164313763 implements MigrationInterface {
  name = 'CreateAccountEvents1796164313763';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."account_event_type" AS ENUM('password_reset', 'password_changed')`);
    await queryRunner.query(
      `CREATE TABLE "account_events" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "type" "public"."account_event_type" NOT NULL, "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "seen_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "account_events_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "account_events_user_id_idx" ON "account_events" ("user_id")`);
    await queryRunner.query(
      `ALTER TABLE "account_events" ADD CONSTRAINT "account_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "account_events" DROP CONSTRAINT "account_events_user_id_fkey"`);
    await queryRunner.query(`DROP INDEX "public"."account_events_user_id_idx"`);
    await queryRunner.query(`DROP TABLE "account_events"`);
    await queryRunner.query(`DROP TYPE "public"."account_event_type"`);
  }
}
