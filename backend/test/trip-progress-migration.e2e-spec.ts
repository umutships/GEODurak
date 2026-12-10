import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { OneActiveTripPerPassenger1796605300000 } from '../src/database/migrations/1796605300000-OneActiveTripPerPassenger';
import { TripInProgressStatus1796605400000 } from '../src/database/migrations/1796605400000-TripInProgressStatus';

const testUrl = process.env.TEST_DATABASE_URL;
const suite = testUrl ? describe : describe.skip;

suite('Trip in-progress migration (PostgreSQL integration)', () => {
  it('upgrades existing data inside one transaction and rolls back safely', async () => {
    if (!new URL(testUrl!).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must target a dedicated database whose name ends in _test.');
    }
    const schema = `progress_${randomUUID().replace(/-/g, '')}`;
    const admin = new DataSource({ type: 'postgres', url: testUrl });
    let scoped: DataSource | undefined;
    await admin.initialize();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      scoped = new DataSource({ type: 'postgres', url: testUrl, schema, extra: { options: `-c search_path=${schema}` } });
      await scoped.initialize();
      await scoped.query(`CREATE TYPE "trips_status_enum" AS ENUM ('pending', 'assigned', 'accepted', 'completed', 'cancelled')`);
      await scoped.query(`CREATE TABLE "trips" ("id" serial PRIMARY KEY, "passengerId" uuid NULL, "status" "trips_status_enum" NOT NULL DEFAULT 'pending')`);
      const runner = scoped.createQueryRunner();
      try {
        await new OneActiveTripPerPassenger1796605300000().up(runner);
        const passenger = randomUUID();
        await runner.query(`INSERT INTO "trips" ("passengerId", "status") VALUES ($1, 'accepted')`, [passenger]);
        const migration = new TripInProgressStatus1796605400000();

        await runner.startTransaction();
        await migration.up(runner);
        await runner.commitTransaction();

        await runner.query(`UPDATE "trips" SET "status" = 'in_progress'`);
        await expect(runner.query(`INSERT INTO "trips" ("passengerId") VALUES ($1)`, [passenger])).rejects.toThrow(/UQ_trips_one_active_per_passenger/);
        await expect(migration.down(runner)).rejects.toThrow(/in progress/);

        await runner.query(`UPDATE "trips" SET "status" = 'completed'`);
        await runner.startTransaction();
        await migration.down(runner);
        await runner.commitTransaction();
        await expect(runner.query(`UPDATE "trips" SET "status" = 'in_progress'`)).rejects.toThrow();
      } finally {
        await runner.release();
      }
    } finally {
      if (scoped?.isInitialized) await scoped.destroy();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  }, 30000);
});
