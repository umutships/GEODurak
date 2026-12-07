import { MigrationInterface, QueryRunner } from 'typeorm';

export class PassengerIdentityAndTripCoordinates1796605200000 implements MigrationInterface {
  name = 'PassengerIdentityAndTripCoordinates1796605200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "users_role_enum" ADD VALUE IF NOT EXISTS 'passenger'`);
    await queryRunner.query(`
      ALTER TABLE "trips"
        ADD COLUMN IF NOT EXISTS "passengerId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "pickupLatitude" double precision NULL,
        ADD COLUMN IF NOT EXISTS "pickupLongitude" double precision NULL,
        ADD COLUMN IF NOT EXISTS "destinationLatitude" double precision NULL,
        ADD COLUMN IF NOT EXISTS "destinationLongitude" double precision NULL,
        ADD COLUMN IF NOT EXISTS "pickupAddress" character varying(255) NULL,
        ADD COLUMN IF NOT EXISTS "destinationAddress" character varying(255) NULL
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_trips_passengerId_users_id' AND conrelid = 'trips'::regclass) THEN
          ALTER TABLE "trips" ADD CONSTRAINT "FK_trips_passengerId_users_id"
            FOREIGN KEY ("passengerId") REFERENCES "users"("id") ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_trips_pickup_coordinates' AND conrelid = 'trips'::regclass) THEN
          ALTER TABLE "trips" ADD CONSTRAINT "CHK_trips_pickup_coordinates"
            CHECK (("pickupLatitude" IS NULL) = ("pickupLongitude" IS NULL) AND
              ("pickupLatitude" IS NULL OR "pickupLatitude" BETWEEN -90 AND 90) AND
              ("pickupLongitude" IS NULL OR "pickupLongitude" BETWEEN -180 AND 180));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_trips_destination_coordinates' AND conrelid = 'trips'::regclass) THEN
          ALTER TABLE "trips" ADD CONSTRAINT "CHK_trips_destination_coordinates"
            CHECK (("destinationLatitude" IS NULL) = ("destinationLongitude" IS NULL) AND
              ("destinationLatitude" IS NULL OR "destinationLatitude" BETWEEN -90 AND 90) AND
              ("destinationLongitude" IS NULL OR "destinationLongitude" BETWEEN -180 AND 180));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_trips_passenger_request_fields' AND conrelid = 'trips'::regclass) THEN
          ALTER TABLE "trips" ADD CONSTRAINT "CHK_trips_passenger_request_fields"
            CHECK ("passengerId" IS NULL OR
              ("pickupLatitude" IS NOT NULL AND "pickupLongitude" IS NOT NULL AND
               "destinationLatitude" IS NOT NULL AND "destinationLongitude" IS NOT NULL AND
               "pickupAddress" IS NOT NULL AND "destinationAddress" IS NOT NULL));
        END IF;
      END $$;
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trips_passengerId" ON "trips" ("passengerId")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "users" WHERE "role"::text = 'passenger'`,
    );
    if (Number(count) > 0) {
      throw new Error('Cannot roll back passenger role while passenger accounts exist. Export or remove them first.');
    }

    await queryRunner.query(`DROP INDEX "IDX_trips_passengerId"`);
    await queryRunner.query(`
      ALTER TABLE "trips"
        DROP CONSTRAINT "CHK_trips_passenger_request_fields",
        DROP CONSTRAINT "CHK_trips_destination_coordinates",
        DROP CONSTRAINT "CHK_trips_pickup_coordinates",
        DROP CONSTRAINT "FK_trips_passengerId_users_id",
        DROP COLUMN "destinationAddress",
        DROP COLUMN "pickupAddress",
        DROP COLUMN "destinationLongitude",
        DROP COLUMN "destinationLatitude",
        DROP COLUMN "pickupLongitude",
        DROP COLUMN "pickupLatitude",
        DROP COLUMN "passengerId"
    `);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT`);
    await queryRunner.query(`CREATE TYPE "users_role_enum_old" AS ENUM ('driver', 'admin')`);
    await queryRunner.query(`
      ALTER TABLE "users" ALTER COLUMN "role" TYPE "users_role_enum_old"
        USING ("role"::text::"users_role_enum_old")
    `);
    await queryRunner.query(`DROP TYPE "users_role_enum"`);
    await queryRunner.query(`ALTER TYPE "users_role_enum_old" RENAME TO "users_role_enum"`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'driver'`);
  }
}
