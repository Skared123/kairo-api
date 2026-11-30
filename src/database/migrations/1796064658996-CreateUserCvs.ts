import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserCvs1796064658996 implements MigrationInterface {
  name = 'CreateUserCvs1796064658996';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "user_cvs" ("user_id" uuid NOT NULL, "content" text NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "user_cvs_pkey" PRIMARY KEY ("user_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_cvs" ADD CONSTRAINT "user_cvs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_cvs" DROP CONSTRAINT "user_cvs_user_id_fkey"`);
    await queryRunner.query(`DROP TABLE "user_cvs"`);
  }
}
