import { MigrationInterface, QueryRunner } from 'typeorm';

export class OneActiveTripPerPassenger1796605300000 implements MigrationInterface {
  name = 'OneActiveTripPerPassenger1796605300000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_trips_one_active_per_passenger"
      ON "trips" ("passengerId")
      WHERE "passengerId" IS NOT NULL AND "status" IN ('pending', 'assigned', 'accepted')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_trips_one_active_per_passenger"`);
  }
}
