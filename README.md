# GeoDurak

GeoDurak is a prototype taxi-station dispatch and management system. It explores how a station can coordinate passenger requests and available drivers using location-aware eligibility, a FIFO driver queue, and real-time updates.

The project is intended for local development and portfolio demonstration. It is not a production-ready transportation service.

## Problem statement

Taxi stations need a clear way to coordinate passenger requests with available drivers while respecting station membership, driver availability, and pickup location. GeoDurak models that workflow with a station queue and geofence-aware dispatch, while keeping trip records in a relational database.

## How it works

Drivers share their location and availability. The backend checks whether they are within their station's geofence and can place eligible drivers in that station's queue. Passenger requests are associated with a station and dispatched to the next eligible driver. Drivers can accept or decline an offer; offers that time out are reassigned. Redis stores queue ordering and assignment reservations, while PostgreSQL stores users, stations, drivers, and trips. On backend startup or Redis recovery, assignment state is reconciled against PostgreSQL and pending station requests are dispatched again.

Socket.IO carries live driver and admin updates. Clients should request a fresh state snapshot after connecting because Pub/Sub notifications are not a durable event log.

## Roles

- **Passenger:** registers, signs in, creates a trip request, and views their own trips through the passenger API.
- **Driver:** signs in, reports location and availability, joins or leaves the station queue, and responds to assigned trips through the mobile client and authenticated socket events.
- **Administrator:** manages station operations, queue order, trips, and driver availability through the admin panel and admin-authorized endpoints/events.

Role guards and ownership checks protect the API and socket actions. Passenger trip queries are scoped to the authenticated passenger. Driver socket events require an access token and bind the supplied driver ID to the token identity.

## Core features

- Passenger registration, login, refresh-token rotation, profile, trip request, and trip history endpoints.
- Driver availability and geofence-aware station queues.
- FIFO dispatch with atomic Redis queue operations, reservation tracking, timeout reassignment, and recovery reconciliation.
- PostgreSQL conditional updates and a per-driver transaction lock to serialize trip assignment.
- Admin controls for queue ordering and operational trip/driver actions.
- Local demo seeding guarded to an isolated `geodurak_demo` database.
- TypeORM migrations for passenger identity and trip coordinates, plus a database constraint that permits one active trip per passenger.

## Technology

- Backend: Node.js, TypeScript, NestJS, TypeORM, Socket.IO
- Database: PostgreSQL with PostGIS
- Queue and transient coordination: Redis 7 with Lua scripts and Pub/Sub
- Admin web app: React and Vite
- Mobile app: React Native and Expo
- Local service orchestration: Docker Compose (PostgreSQL and Redis)

## Architecture

```text
Mobile app ── REST / Socket.IO ──┐
                                 ├── NestJS API ── PostgreSQL + PostGIS
Admin web ─── REST / Socket.IO ──┘       │
                                         └── Redis
                                             ├── station FIFO queues
                                             ├── assignment reservations
                                             └── transient Pub/Sub notifications
```

PostgreSQL is the durable source for trip and identity records. Redis coordinates queue operations and live dispatch notifications; it does not provide a distributed transaction with PostgreSQL. The queue gateway keeps driver-to-socket mappings in process memory, so a socket connected to another backend instance may not receive a targeted event. Clients should recover by requesting a new snapshot.

## Repository layout

```text
backend/   NestJS API, entities, migrations, seed, and tests
admin/     React/Vite administrator interface
mobile/    Expo mobile application
```

## Requirements

- Node.js and npm (use a current Node.js LTS release)
- Docker and Docker Compose, or separately managed PostgreSQL with PostGIS and Redis 7
- For physical-device Expo testing, a reachable LAN address for the backend

## Local setup

Install dependencies from the repository root:

```bash
npm install
npm install --prefix backend
npm install --prefix admin
npm install --prefix mobile
```

The root `npm run install:all` script is also available for the three application packages.

Start local PostgreSQL and Redis with Docker Compose if you are using the Compose database. Compose requires a local `POSTGRES_PASSWORD`; pass it through the environment without adding it to a tracked file:

```bash
POSTGRES_PASSWORD='choose-a-local-password' npm run docker:up
```

Do not start the Compose PostgreSQL service if you intend to use an existing local database. Configure a dedicated, least-privilege application database role and database instead. The application must not connect as the PostgreSQL superuser.

Copy `backend/.env.example` to `backend/.env` and set values appropriate to your local services. The template is not a credential store. In particular, set a random `JWT_SECRET` with at least 32 characters. Keep actual `.env` files out of Git.

Apply schema changes explicitly and build the backend:

```bash
cd backend
npm run migration:run
npm run build
```

Then start the backend (`npm run start:dev` from `backend`), the admin app (`npm run dev --prefix admin` from the root), and Expo (`npm start --prefix mobile` from the root) in separate terminals. Backend API defaults to `http://localhost:3000`; the Vite admin app defaults to `http://localhost:5173`. Configure the mobile app's API URL for the device or emulator you use; `localhost` on a physical phone refers to the phone itself.

The root `npm start` command starts all three applications concurrently. It does not apply migrations or seed data.

## Environment configuration

The backend reads configuration from environment variables (and `backend/.env` for local development). Important settings include:

| Variable | Purpose |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | PostgreSQL connection |
| `DB_SYNC` | Schema synchronization; keep `false` and use migrations |
| `JWT_SECRET` | Signing key; use an environment-specific random value of at least 32 characters |
| `REDIS_URL` | Optional complete Redis connection URL |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_DB` | Redis connection when `REDIS_URL` is not set |
| `NODE_ENV`, `DEMO_MODE` | Runtime and guarded local demo mode |
| `PORT`, `CORS_ORIGIN` | HTTP port and allowed browser origin |

Production validation requires explicit database credentials, disallows schema synchronization and the demo database, and requires an authenticated non-local Redis URL. Redis keyspace notifications for expired keys (`notify-keyspace-events Ex`) are needed for heartbeat timeout eviction.

## Database and migrations

TypeORM schema synchronization is disabled. Review [backend/MIGRATIONS.md](backend/MIGRATIONS.md) before applying or reverting a migration. Use `npm run migration:show`, `npm run migration:run`, and (only when intentionally rolling back) `npm run migration:revert` from `backend`. Do not run migrations against a database containing important data without an appropriate backup and review.

For an isolated local demo, create a separate `geodurak_demo` PostgreSQL database with PostGIS and use Redis DB 1. Configure a separate private, untracked `backend/.env.demo` with `DB_NAME=geodurak_demo`, `DEMO_MODE=true`, `NODE_ENV=development`, a unique JWT secret, and distinct `DEMO_ADMIN_PASSWORD` and `DEMO_DRIVER_PASSWORD` values. Apply migrations before seeding. Follow the [demo setup and rerun instructions](backend/MIGRATIONS.md#isolated-demo-environment). Never point demo settings at `geodurak` or `geodurak_test`; demo accounts and seed records are for local demonstration only.

## Tests and build

From `backend`:

```bash
npm test -- --runInBand
npm run build
npm run test:e2e
```

The default Jest suite is primarily unit-level and uses mocks. Redis-backed tests require a disposable Redis database that can be cleared:

```bash
REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis-integration
REDIS_TEST_URL=redis://localhost:6379/15 npm run test:multi-instance
```

The PostgreSQL assignment integration test is run separately with `npm run test:postgres-integration`; it requires an explicitly configured, disposable test database. It is not part of the default unit suite. The end-to-end and PostgreSQL test suites may initialize or modify schema/data, so run them only against an isolated test database. Do not run them against a database with user data. Integration coverage is environment-dependent and should not be considered passed unless its command was run successfully.

## Development status

The repository contains the Phase 1 passenger API and identity work and Phase 2A dispatch/recovery work, with driver, passenger, and administrator prototype flows. The backend has unit tests and opt-in Redis/PostgreSQL integration suites. The mobile and admin applications provide prototype interfaces.

This remains an active prototype. Passenger trip cancellation is not exposed through the passenger API yet. Redis and PostgreSQL changes are not one atomic distributed transaction; a crash can leave a short reconciliation window. Cross-instance targeted socket delivery is limited by in-memory socket maps. Full deployment hardening, operational observability, broader end-to-end validation, and production service guarantees are not claimed as complete.
