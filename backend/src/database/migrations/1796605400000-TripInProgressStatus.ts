import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the started-but-not-finished state between accepted and completed. */
export class TripInProgressStatus1796605400000 implements MigrationInterface {
  name = 'TripInProgressStatus1796605400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "trips_status_enum" ADD VALUE IF NOT EXISTS 'in_progress' BEFORE 'completed'`);
    await queryRunner.query(`ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP NULL`);
    // PostgreSQL cannot use a new enum value before the transaction commits, so
    // "active" is expressed as "not finished" instead of listing the new value.
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_trips_one_active_per_passenger"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_trips_one_active_per_passenger"
      ON "trips" ("passengerId")
      WHERE "passengerId" IS NOT NULL AND "status" NOT IN ('completed', 'cancelled')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "trips" WHERE "status"::text = 'in_progress'`,
    );
    if (Number(count) > 0) {
      throw new Error('Cannot roll back while trips are in progress. Complete or cancel them first.');
    }
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_trips_one_active_per_passenger"`);
    await queryRunner.query(`ALTER TABLE "trips" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(`ALTER TYPE "trips_status_enum" RENAME TO "trips_status_enum_with_progress"`);
    await queryRunner.query(`CREATE TYPE "trips_status_enum" AS ENUM ('pending', 'assigned', 'accepted', 'completed', 'cancelled')`);
    await queryRunner.query(`
      ALTER TABLE "trips" ALTER COLUMN "status" TYPE "trips_status_enum"
        USING ("status"::text::"trips_status_enum")
    `);
    await queryRunner.query(`ALTER TABLE "trips" ALTER COLUMN "status" SET DEFAULT 'pending'`);
    await queryRunner.query(`DROP TYPE "trips_status_enum_with_progress"`);
    await queryRunner.query(`ALTER TABLE "trips" DROP COLUMN IF EXISTS "startedAt"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_trips_one_active_per_passenger"
      ON "trips" ("passengerId")
      WHERE "passengerId" IS NOT NULL AND "status" IN ('pending', 'assigned', 'accepted')
    `);
  }
}
