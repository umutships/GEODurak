import { MigrationInterface, QueryRunner } from 'typeorm';

/** Existing drivers stay approved; the application marks new self-registrations as pending. */
export class DriverApproval1796605500000 implements MigrationInterface {
  name = 'DriverApproval1796605500000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "drivers" ADD COLUMN IF NOT EXISTS "isApproved" boolean NOT NULL DEFAULT true`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "drivers" WHERE "isApproved" = false`);
    if (Number(count) > 0) {
      throw new Error('Cannot roll back while drivers await approval; they would become approved by dropping the column.');
    }
    await queryRunner.query(`ALTER TABLE "drivers" DROP COLUMN IF EXISTS "isApproved"`);
  }
}
