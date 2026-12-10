import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { PassengerIdentityAndTripCoordinates1796605200000 } from '../src/database/migrations/1796605200000-PassengerIdentityAndTripCoordinates';
import { Trip } from '../src/trips/trip.entity';
import { TripsService } from '../src/trips/trips.service';
import { DriversService } from '../src/drivers/drivers.service';
import { User } from '../src/auth/user.entity';

const testUrl = process.env.TEST_DATABASE_URL;
const migrationSuite = testUrl ? describe : describe.skip;

migrationSuite('Passenger foundation migration (PostgreSQL integration)', () => {
  it('preserves legacy records, enforces new constraints, and protects rollback with passenger data', async () => {
    const databaseName = new URL(testUrl!).pathname.slice(1);
    if (!databaseName.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must target a dedicated database whose name ends in _test.');
    }

    const schema = `phase1_${randomUUID().replace(/-/g, '')}`;
    const admin = new DataSource({ type: 'postgres', url: testUrl });
    let scoped: DataSource | undefined;
    await admin.initialize();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      scoped = new DataSource({ type: 'postgres', url: testUrl, schema, extra: { options: `-c search_path=${schema}` }, entities: [User, Trip] });
      await scoped.initialize();
      await scoped.query(`CREATE TYPE "users_role_enum" AS ENUM ('driver', 'admin')`);
      await scoped.query(`CREATE TYPE "trips_status_enum" AS ENUM ('pending', 'assigned', 'accepted', 'completed', 'cancelled')`);
      await scoped.query(`
        CREATE TABLE "users" (
          "id" uuid PRIMARY KEY,
          "role" "users_role_enum" NOT NULL DEFAULT 'driver',
          "phone" varchar NOT NULL UNIQUE,
          "passwordHash" varchar NOT NULL,
          "name" varchar NULL,
          "refreshToken" varchar NULL,
          "createdAt" timestamp NOT NULL DEFAULT now(),
          "updatedAt" timestamp NOT NULL DEFAULT now()
        )
      `);
      await scoped.query(`
        CREATE TABLE "trips" (
          "id" uuid PRIMARY KEY,
          "driverId" uuid NULL,
          "stationId" uuid NOT NULL,
          "customerName" varchar(255) NULL,
          "customerPhone" varchar(20) NULL,
          "destination" varchar(500) NULL,
          "status" "trips_status_enum" NOT NULL DEFAULT 'pending',
          "assignedAt" timestamp NULL,
          "acceptedAt" timestamp NULL,
          "completedAt" timestamp NULL,
          "createdAt" timestamp NOT NULL DEFAULT now(),
          "updatedAt" timestamp NOT NULL DEFAULT now()
        )
      `);

      const legacyUserId = randomUUID();
      const legacyTripId = randomUUID();
      await scoped.query(`INSERT INTO "users" ("id", "phone", "passwordHash") VALUES ($1, '05550000001', 'hash')`, [legacyUserId]);
      await scoped.query(`INSERT INTO "trips" ("id", "stationId") VALUES ($1, $2)`, [legacyTripId, randomUUID()]);

      const migration = new PassengerIdentityAndTripCoordinates1796605200000();
      const legacySchema = await scoped.query(`
        SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = $1 AND table_name IN ('users', 'trips')
        ORDER BY table_name, ordinal_position
      `, [schema]);
      const legacyConstraints = await scoped.query(`
        SELECT table_name, constraint_name, constraint_type
        FROM information_schema.table_constraints
        WHERE constraint_schema = $1 AND table_name IN ('users', 'trips')
        ORDER BY table_name, constraint_name
      `, [schema]);
      const legacyIndexes = await scoped.query(`
        SELECT tablename, indexname, indexdef FROM pg_indexes
        WHERE schemaname = $1 AND tablename IN ('users', 'trips')
        ORDER BY tablename, indexname
      `, [schema]);
      const queryRunner = scoped.createQueryRunner();
      await queryRunner.connect();
      try {
        await migration.up(queryRunner);
        const passengerColumns = await scoped.query(`
          SELECT column_name, data_type, udt_name, character_maximum_length, is_nullable
          FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'trips'
            AND column_name = ANY($2::text[])
          ORDER BY column_name
        `, [schema, ['passengerId', 'pickupLatitude', 'pickupLongitude', 'destinationLatitude', 'destinationLongitude', 'pickupAddress', 'destinationAddress']]);
        expect(passengerColumns).toEqual(expect.arrayContaining([
          { column_name: 'passengerId', data_type: 'uuid', udt_name: 'uuid', character_maximum_length: null, is_nullable: 'YES' },
          { column_name: 'pickupLatitude', data_type: 'double precision', udt_name: 'float8', character_maximum_length: null, is_nullable: 'YES' },
          { column_name: 'pickupLongitude', data_type: 'double precision', udt_name: 'float8', character_maximum_length: null, is_nullable: 'YES' },
          { column_name: 'destinationLatitude', data_type: 'double precision', udt_name: 'float8', character_maximum_length: null, is_nullable: 'YES' },
          { column_name: 'destinationLongitude', data_type: 'double precision', udt_name: 'float8', character_maximum_length: null, is_nullable: 'YES' },
          { column_name: 'pickupAddress', data_type: 'character varying', udt_name: 'varchar', character_maximum_length: 255, is_nullable: 'YES' },
          { column_name: 'destinationAddress', data_type: 'character varying', udt_name: 'varchar', character_maximum_length: 255, is_nullable: 'YES' },
        ]));
        expect(passengerColumns).toHaveLength(7);
        const addedConstraints = await scoped.query(`
          SELECT c.conname, c.contype, pg_get_constraintdef(c.oid) AS definition,
            c.confdeltype,
            local_column.attname AS local_column,
            referenced_relation.relname AS referenced_table,
            referenced_column.attname AS referenced_column
          FROM pg_constraint c
          LEFT JOIN pg_class referenced_relation ON referenced_relation.oid = c.confrelid
          LEFT JOIN pg_attribute local_column
            ON local_column.attrelid = c.conrelid AND local_column.attnum = c.conkey[1]
          LEFT JOIN pg_attribute referenced_column
            ON referenced_column.attrelid = c.confrelid AND referenced_column.attnum = c.confkey[1]
          WHERE c.connamespace = $1::regnamespace
            AND c.conrelid = 'trips'::regclass
            AND c.conname = ANY($2::text[])
        `, [schema, ['FK_trips_passengerId_users_id', 'CHK_trips_pickup_coordinates', 'CHK_trips_destination_coordinates', 'CHK_trips_passenger_request_fields']]);
        expect(addedConstraints).toHaveLength(4);
        expect(addedConstraints.find((c: any) => c.conname === 'FK_trips_passengerId_users_id')).toMatchObject({
          contype: 'f',
          local_column: 'passengerId',
          referenced_table: 'users',
          referenced_column: 'id',
          confdeltype: 'n',
        });
        const pickupCheck = addedConstraints.find((c: any) => c.conname === 'CHK_trips_pickup_coordinates');
        const destinationCheck = addedConstraints.find((c: any) => c.conname === 'CHK_trips_destination_coordinates');
        const requestCheck = addedConstraints.find((c: any) => c.conname === 'CHK_trips_passenger_request_fields');
        expect(pickupCheck).toMatchObject({ contype: 'c' });
        expect(pickupCheck.definition).toMatch(/pickupLatitude.*pickupLongitude/);
        expect(pickupCheck.definition).toMatch(/-90[\s\S]*?90/);
        expect(pickupCheck.definition).toMatch(/-180[\s\S]*?180/);
        expect(destinationCheck).toMatchObject({ contype: 'c' });
        expect(destinationCheck.definition).toMatch(/destinationLatitude.*destinationLongitude/);
        expect(destinationCheck.definition).toMatch(/-90[\s\S]*?90/);
        expect(destinationCheck.definition).toMatch(/-180[\s\S]*?180/);
        expect(requestCheck).toMatchObject({ contype: 'c' });
        expect(requestCheck.definition).toMatch(/"?passengerId"?\s+IS\s+NULL/);
        for (const field of ['pickupLatitude', 'pickupLongitude', 'destinationLatitude', 'destinationLongitude', 'pickupAddress', 'destinationAddress']) {
          expect(requestCheck.definition).toContain(`"${field}" IS NOT NULL`);
        }
        const passengerIndex = await scoped.query(`
          SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND tablename = 'trips' AND indexname = 'IDX_trips_passengerId'
        `, [schema]);
        expect(passengerIndex).toHaveLength(1);
        expect(passengerIndex[0].indexdef).toMatch(/USING btree \("passengerId"\)/);
        const [user] = await scoped.query(`SELECT "role"::text AS role FROM "users" WHERE "id" = $1`, [legacyUserId]);
        const [trip] = await scoped.query(`SELECT "passengerId", "pickupLatitude" FROM "trips" WHERE "id" = $1`, [legacyTripId]);
        expect(user.role).toBe('driver');
        expect(trip.passengerId).toBeNull();
        expect(trip.pickupLatitude).toBeNull();
        expect(await scoped.query(`SELECT "id", "stationId", "status"::text AS status FROM "trips" WHERE "id" = $1`, [legacyTripId])).toEqual([
          expect.objectContaining({ id: legacyTripId, stationId: expect.any(String), status: 'pending' }),
        ]);

        const passengerId = randomUUID();
        await scoped.query(`INSERT INTO "users" ("id", "phone", "passwordHash", "role") VALUES ($1, '05550000002', 'hash', 'passenger')`, [passengerId]);
        const passengerTripId = randomUUID();
        await scoped.query(`
          INSERT INTO "trips" ("id", "stationId", "passengerId", "pickupLatitude", "pickupLongitude", "destinationLatitude", "destinationLongitude", "pickupAddress", "destinationAddress")
          VALUES ($1, $2, $3, 41.01, 28.97, 40.99, 29.02, 'Pickup', 'Destination')
        `, [passengerTripId, randomUUID(), passengerId]);
        // The current entity also reads startedAt (added by a later migration).
        await scoped.query(`ALTER TABLE "trips" ADD COLUMN "startedAt" timestamp NULL`);
        const tripsService = new TripsService(scoped.getRepository(Trip), {} as DriversService);
        expect((await tripsService.requirePassengerTrip(passengerId, passengerTripId)).id).toBe(passengerTripId);
        await expect(tripsService.requirePassengerTrip(legacyUserId, passengerTripId)).rejects.toThrow(/Trip not found/);
        await expect(scoped.query(`
          INSERT INTO "trips" ("id", "stationId", "passengerId", "pickupLatitude", "pickupLongitude")
          VALUES ($1, $2, $3, 91, 28)
        `, [randomUUID(), randomUUID(), passengerId])).rejects.toThrow();
        await scoped.query(`ALTER TABLE "trips" DROP COLUMN "startedAt"`);
        await expect(migration.down(queryRunner)).rejects.toThrow(/passenger accounts exist/);
        await scoped.query(`DELETE FROM "users" WHERE "id" = $1`, [passengerId]);
        const [orphanedTrip] = await scoped.query(`SELECT "passengerId" FROM "trips" WHERE "id" = $1`, [passengerTripId]);
        expect(orphanedTrip.passengerId).toBeNull();
        await migration.down(queryRunner);
        const afterDownColumns = await scoped.query(`
          SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
          FROM information_schema.columns WHERE table_schema = $1 AND table_name IN ('users', 'trips')
          ORDER BY table_name, ordinal_position
        `, [schema]);
        const afterDownConstraints = await scoped.query(`
          SELECT table_name, constraint_name, constraint_type FROM information_schema.table_constraints
          WHERE constraint_schema = $1 AND table_name IN ('users', 'trips')
          ORDER BY table_name, constraint_name
        `, [schema]);
        const afterDownIndexes = await scoped.query(`
          SELECT tablename, indexname, indexdef FROM pg_indexes
          WHERE schemaname = $1 AND tablename IN ('users', 'trips') ORDER BY tablename, indexname
        `, [schema]);
        expect(afterDownColumns).toEqual(legacySchema);
        expect(afterDownConstraints).toEqual(legacyConstraints);
        expect(afterDownIndexes).toEqual(legacyIndexes);
        const roleLabelsAfterDown = await scoped.query(`
          SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typnamespace = $1::regnamespace AND t.typname = 'users_role_enum' ORDER BY e.enumsortorder
        `, [schema]);
        expect(roleLabelsAfterDown.map((row: { enumlabel: string }) => row.enumlabel)).toEqual(['driver', 'admin']);
        const [legacyAfterDown] = await scoped.query(`SELECT "role"::text AS role FROM "users" WHERE "id" = $1`, [legacyUserId]);
        expect(legacyAfterDown.role).toBe('driver');

        await migration.up(queryRunner);
        const reappliedColumns = await scoped.query(`
          SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'trips'
            AND column_name = ANY($2::text[])
        `, [schema, ['passengerId', 'pickupLatitude', 'pickupLongitude', 'destinationLatitude', 'destinationLongitude', 'pickupAddress', 'destinationAddress']]);
        expect(reappliedColumns).toHaveLength(7);
        const reappliedIndex = await scoped.query(`SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'IDX_trips_passengerId'`, [schema]);
        expect(reappliedIndex).toHaveLength(1);
        const reappliedConstraints = await scoped.query(`
          SELECT conname FROM pg_constraint WHERE connamespace = $1::regnamespace
            AND conrelid = 'trips'::regclass
            AND conname = ANY($2::text[])
        `, [schema, ['FK_trips_passengerId_users_id', 'CHK_trips_pickup_coordinates', 'CHK_trips_destination_coordinates', 'CHK_trips_passenger_request_fields']]);
        expect(reappliedConstraints).toHaveLength(4);
        const reappliedRoleLabels = await scoped.query(`
          SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typnamespace = $1::regnamespace AND t.typname = 'users_role_enum' ORDER BY e.enumsortorder
        `, [schema]);
        expect(reappliedRoleLabels.map((row: { enumlabel: string }) => row.enumlabel)).toEqual(['driver', 'admin', 'passenger']);
      } finally {
        await queryRunner.release();
      }
    } finally {
      if (scoped?.isInitialized) await scoped.destroy();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  }, 30000);
});
