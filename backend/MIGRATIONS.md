# Database migrations

The application does not run migrations automatically and its production TypeORM configuration keeps `synchronize` disabled. Run migrations as an explicit deployment step from `backend/` after taking a database backup.

## One-time database preparation

The initial schema uses PostGIS geometry types and the `uuid_generate_v4()` function. A database administrator must install these extensions in the target database once before running the migrations. The application role does not need superuser privileges or permission to create extensions. Connect `psql` as a database administrator and run this command, substituting the intended database name:

```bash
psql -d DATABASE_NAME -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
```

The command is safe to repeat if an extension is already installed. Run it separately for each database that needs the schema (including a dedicated test database). The initial migration assumes both extensions are available and does not attempt to create or remove them.

```bash
npm run migration:show
npm run migration:run
```

For another dotenv file, set `DOTENV_CONFIG_PATH` for the command, for example:

```bash
DOTENV_CONFIG_PATH=.env.demo npm run migration:show
DOTENV_CONFIG_PATH=.env.demo npm run migration:run
```

This Phase 1 migration is additive: existing users and trips remain valid, and all new trip fields are nullable for legacy/admin-created trips. Passenger-owned rows require both coordinates and both address labels. The migration adds the `passenger` enum value and a nullable trip-to-user foreign key with `ON DELETE SET NULL`.

## Isolated demo environment

The demo seed is restricted to `NODE_ENV` other than `production`, `DEMO_MODE=true`, and `DB_NAME=geodurak_demo`. Create that database separately, then create a dedicated, non-superuser database role with access only to it. Do not point demo commands at `geodurak` or `geodurak_test`.

From `backend/`, create a private `.env.demo` file (do not commit it) with `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME=geodurak_demo`, `NODE_ENV=development`, `DEMO_MODE=true`, a unique `JWT_SECRET` of at least 32 characters, and unique `DEMO_ADMIN_PASSWORD` and `DEMO_DRIVER_PASSWORD` values of at least 10 characters each. Keep the two account passwords distinct. The seed hashes these values with bcrypt using the same cost factor as the authentication service; it does not print them. Restrict the file permissions and keep it out of source control.

Install the required PostGIS and `uuid-ossp` extensions in this database as described above. After verifying the demo environment file targets `geodurak_demo`, run migrations and then the seed:

```bash
DOTENV_CONFIG_PATH=.env.demo npm run migration:show
DOTENV_CONFIG_PATH=.env.demo npm run migration:run
DOTENV_CONFIG_PATH=.env.demo npm run seed:demo
```

Migrations create the schema; the seed has `synchronize` disabled. It creates the demo admin and driver login, sample driver records, stations, and trips only when all four data tables are empty. If any contains a row, the seed stops without inserting or updating seed data; it never deletes existing data. If a prior seed attempt partially inserted rows before failing, inspect the demo database and use an intentional demo-only reset procedure before retrying. Never clear production or test databases.

To roll back the latest migration, first review its impact and run:

```bash
npm run migration:revert
```

The down migration refuses to remove the passenger role while passenger accounts exist. Export or remove those accounts using the approved data-retention procedure before retrying. Rollback removes the new trip fields, so export any passenger trip data first. The migration history is stored in TypeORM's `migrations` table. Never enable `DB_SYNC` in production as a substitute for migrations.

## Later migrations

- `1796605400000-TripInProgressStatus`: adds the `in_progress` trip status and a nullable `startedAt` column, and rebuilds the one-active-trip-per-passenger index to use `status NOT IN ('completed', 'cancelled')`. PostgreSQL cannot use a new enum value in the transaction that adds it, so this migration is written to account for that.
- `1796605500000-DriverApproval`: adds `drivers."isApproved"` (default `true`, so existing drivers stay approved). Newly registered drivers start unapproved until an administrator approves them. The down migration refuses to run while unapproved drivers exist.

Back up the database before applying them, as with any migration.
