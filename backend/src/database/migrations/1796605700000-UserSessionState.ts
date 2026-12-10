import { MigrationInterface, QueryRunner } from 'typeorm';

/** Allows disabling accounts and revoking already-issued access tokens on logout. */
export class UserSessionState1796605700000 implements MigrationInterface {
  name = 'UserSessionState1796605700000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tokenVersion" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isActive" boolean NOT NULL DEFAULT true`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "users" WHERE "isActive" = false OR "tokenVersion" <> 1`,
    )) as Array<{ count: number | string }>;
    if (Number(count) > 0) {
      throw new Error(
        'Cannot remove user session state while accounts are disabled or access tokens have been revoked.',
      );
    }
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "isActive"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "tokenVersion"`,
    );
  }
}
