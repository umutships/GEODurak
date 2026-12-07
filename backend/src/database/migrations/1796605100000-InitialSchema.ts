import { MigrationInterface, QueryRunner } from 'typeorm';

/** Base schema required by the passenger and active-trip migrations. */
export class InitialSchema1796605100000 implements MigrationInterface {
  name = 'InitialSchema1796605100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // PostGIS and uuid-ossp are provisioned by a database administrator before migrations.
    await queryRunner.query(`CREATE TYPE "users_role_enum" AS ENUM ('driver', 'admin')`);
    await queryRunner.query(`CREATE TYPE "drivers_status_enum" AS ENUM ('available', 'busy', 'offline')`);
    await queryRunner.query(`CREATE TYPE "trips_status_enum" AS ENUM ('pending', 'assigned', 'accepted', 'completed', 'cancelled')`);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "phone" character varying NOT NULL,
        "passwordHash" character varying NOT NULL,
        "role" "users_role_enum" NOT NULL DEFAULT 'driver',
        "name" character varying NULL,
        "refreshToken" character varying NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_users_phone" UNIQUE ("phone")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "stations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(255) NOT NULL,
        "geofence" geometry(Polygon,4326) NOT NULL,
        "radiusMeters" integer NOT NULL DEFAULT 100,
        "centerLat" double precision NOT NULL,
        "centerLng" double precision NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stations_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "drivers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(255) NOT NULL,
        "licensePlate" character varying(50) NOT NULL,
        "phone" character varying(20) NULL,
        "location" geometry(Point,4326) NULL,
        "isInsideGeofence" boolean NOT NULL DEFAULT false,
        "status" "drivers_status_enum" NOT NULL DEFAULT 'offline',
        "joinedQueueAt" TIMESTAMP NULL,
        "lastGeofenceExitAt" TIMESTAMP NULL,
        "stationId" uuid NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_drivers_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_drivers_licensePlate" UNIQUE ("licensePlate"),
        CONSTRAINT "FK_drivers_stationId_stations_id" FOREIGN KEY ("stationId") REFERENCES "stations"("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "trips" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "driverId" uuid NULL,
        "stationId" uuid NOT NULL,
        "customerName" character varying(255) NULL,
        "customerPhone" character varying(20) NULL,
        "destination" character varying(500) NULL,
        "status" "trips_status_enum" NOT NULL DEFAULT 'pending',
        "assignedAt" TIMESTAMP NULL,
        "acceptedAt" TIMESTAMP NULL,
        "completedAt" TIMESTAMP NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_trips_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_trips_driverId_drivers_id" FOREIGN KEY ("driverId") REFERENCES "drivers"("id"),
        CONSTRAINT "FK_trips_stationId_stations_id" FOREIGN KEY ("stationId") REFERENCES "stations"("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_trips_driverId" ON "trips" ("driverId")`);
    await queryRunner.query(`CREATE INDEX "IDX_trips_stationId" ON "trips" ("stationId")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "trips"`);
    await queryRunner.query(`DROP TABLE "drivers"`);
    await queryRunner.query(`DROP TABLE "stations"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "trips_status_enum"`);
    await queryRunner.query(`DROP TYPE "drivers_status_enum"`);
    await queryRunner.query(`DROP TYPE "users_role_enum"`);
    // The extension may be shared by other applications; leave it installed.
  }
}
