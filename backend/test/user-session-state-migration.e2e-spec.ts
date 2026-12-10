import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { UserSessionState1796605700000 } from '../src/database/migrations/1796605700000-UserSessionState';

const testUrl = process.env.TEST_DATABASE_URL;
const suite = testUrl ? describe : describe.skip;

suite('User session state migration (PostgreSQL integration)', () => {
  it('preserves existing users, defaults session fields, and protects rollback state', async () => {
    const parsed = new URL(testUrl!);
    if (
      !parsed.pathname.slice(1).endsWith('_test') ||
      !/test/i.test(decodeURIComponent(parsed.username))
    ) {
      throw new Error(
        'TEST_DATABASE_URL must target a dedicated *_test database with a test role.',
      );
    }

    const schema = `session_state_${randomUUID().replace(/-/g, '')}`;
    const admin = new DataSource({ type: 'postgres', url: testUrl });
    let scoped: DataSource | undefined;
    await admin.initialize();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      scoped = new DataSource({
        type: 'postgres',
        url: testUrl,
        schema,
        extra: { options: `-c search_path=${schema}` },
      });
      await scoped.initialize();
      await scoped.query(`
        CREATE TABLE "users" (
          "id" uuid PRIMARY KEY,
          "phone" varchar NOT NULL,
          "refreshToken" varchar NULL
        )
      `);
      const userId = randomUUID();
      await scoped.query(
        `INSERT INTO "users" ("id", "phone", "refreshToken") VALUES ($1, '05550000001', 'digest')`,
        [userId],
      );

      const runner = scoped.createQueryRunner();
      await runner.connect();
      try {
        const migration = new UserSessionState1796605700000();
        await migration.up(runner);
        const user = await runner.query(
          `SELECT "isActive", "tokenVersion", "refreshToken" FROM "users" WHERE "id" = $1`,
          [userId],
        );
        expect(user).toEqual([
          { isActive: true, tokenVersion: 1, refreshToken: 'digest' },
        ]);

        await runner.query(
          `UPDATE "users" SET "isActive" = false, "tokenVersion" = 2 WHERE "id" = $1`,
          [userId],
        );
        await expect(migration.down(runner)).rejects.toThrow(
          'Cannot remove user session state',
        );

        await runner.query(
          `UPDATE "users" SET "isActive" = true, "tokenVersion" = 1 WHERE "id" = $1`,
          [userId],
        );
        await migration.down(runner);
        const existing = await runner.query(
          `SELECT "id", "phone", "refreshToken" FROM "users" WHERE "id" = $1`,
          [userId],
        );
        expect(existing).toEqual([
          { id: userId, phone: '05550000001', refreshToken: 'digest' },
        ]);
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
