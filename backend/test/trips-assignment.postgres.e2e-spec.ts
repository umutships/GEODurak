import { randomUUID } from 'crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { Trip } from '../src/trips/trip.entity';
import { TripsService } from '../src/trips/trips.service';

function connectionOptions() {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const parsed = new URL(url);
    if (parsed.pathname.slice(1) !== 'geodurak_test' || !/test/i.test(parsed.username)) {
      throw new Error('TEST_DATABASE_URL must use the geodurak_test database and a test role.');
    }
    return { url };
  }
  if (process.env.DB_NAME !== 'geodurak_test' || !/test/i.test(process.env.DB_USER ?? '')) {
    throw new Error('Configure TEST_DATABASE_URL for geodurak_test with a test role. The app database is never used for this suite.');
  }
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: 'geodurak_test',
  };
}

const configuredTestUrl = process.env.TEST_DATABASE_URL;
const dedicatedTarget = configuredTestUrl
  ? (() => {
      const parsed = new URL(configuredTestUrl);
      if (parsed.pathname.slice(1) !== 'geodurak_test' || !/test/i.test(decodeURIComponent(parsed.username))) {
        throw new Error('TEST_DATABASE_URL must use the geodurak_test database and a test role.');
      }
      return true;
    })()
  : process.env.DB_NAME === 'geodurak_test' && /test/i.test(process.env.DB_USER ?? '');
const postgresDescribe = dedicatedTarget ? describe : describe.skip;

postgresDescribe('TripsService assignment on PostgreSQL', () => {
  let adminClient: Client;
  let dataSource: DataSource;
  let service: TripsService;
  let schema: string;
  let options: ReturnType<typeof connectionOptions>;
  let connected = false;

  beforeAll(async () => {
    options = connectionOptions();
    const url = process.env.TEST_DATABASE_URL;
    adminClient = new Client(url ? { connectionString: url } : options);
    await adminClient.connect();
    connected = true;
    const identity = await adminClient.query('SELECT current_database() AS database, current_user AS role');
    if (identity.rows[0].database !== 'geodurak_test' || !/test/i.test(identity.rows[0].role)) {
      throw new Error('Refusing PostgreSQL integration test outside geodurak_test with a test role.');
    }

    schema = `dispatch_it_${process.pid}_${randomUUID().replace(/-/g, '')}`;
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    const schemaOptions = process.env.TEST_DATABASE_URL
      ? { url: process.env.TEST_DATABASE_URL }
      : options;
    dataSource = new DataSource({
      type: 'postgres',
      ...schemaOptions,
      schema,
      entities: [Trip],
      synchronize: true,
      migrationsRun: false,
      extra: { options: `-c search_path=${schema},public` },
    } as any);
    await dataSource.initialize();
    await dataSource.query(`CREATE TABLE "${schema}".drivers (id uuid PRIMARY KEY)`);
    service = new TripsService(dataSource.getRepository(Trip), {} as any);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (connected) {
      if (schema) await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await adminClient.end();
    }
  });

  it('allows only one concurrent assignment of one trip to competing drivers', async () => {
    const stationId = randomUUID();
    const trip = await dataSource.getRepository(Trip).save({ stationId, status: 'pending' as any });
    const firstDriver = randomUUID();
    const secondDriver = randomUUID();
    await dataSource.query('INSERT INTO drivers(id) VALUES ($1), ($2)', [firstDriver, secondDriver]);

    const results = await Promise.all([
      service.assignTrip(trip.id, firstDriver),
      service.assignTrip(trip.id, secondDriver),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    const stored = await service.findOne(trip.id);
    expect(stored?.status).toBe('assigned');
    expect([firstDriver, secondDriver]).toContain(stored?.driverId);
  });

  it('prevents one driver from receiving concurrent active trips at different stations', async () => {
    const driverId = randomUUID();
    const first = await dataSource.getRepository(Trip).save({ stationId: randomUUID(), status: 'pending' as any });
    const second = await dataSource.getRepository(Trip).save({ stationId: randomUUID(), status: 'pending' as any });
    await dataSource.query('INSERT INTO drivers(id) VALUES ($1)', [driverId]);

    const results = await Promise.all([
      service.assignTrip(first.id, driverId),
      service.assignTrip(second.id, driverId),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    const active = await dataSource.getRepository(Trip).find({ where: { driverId } });
    expect(active).toHaveLength(1);
    expect(active[0].status).toBe('assigned');
  });

  it('rejects assignment of a newer pending trip until the older one is assigned', async () => {
    const driverId = randomUUID();
    const stationId = randomUUID();
    const earlier = await dataSource.getRepository(Trip).save({
      stationId, status: 'pending' as any, createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    const later = await dataSource.getRepository(Trip).save({
      stationId, status: 'pending' as any, createdAt: new Date('2026-01-01T00:01:00Z'),
    });
    await dataSource.query('INSERT INTO drivers(id) VALUES ($1)', [driverId]);

    await expect(service.assignTrip(later.id, driverId)).resolves.toBeNull();
    await expect(service.assignTrip(earlier.id, driverId)).resolves.toMatchObject({ status: 'assigned' });
    await expect(service.assignTrip(later.id, driverId)).resolves.toBeNull();
  });

  it('enforces accepted -> in_progress -> completed for the assigned driver only', async () => {
    const driverId = randomUUID();
    const otherDriver = randomUUID();
    await dataSource.query('INSERT INTO drivers(id) VALUES ($1)', [driverId]);
    const trip = await dataSource.getRepository(Trip).save({ stationId: randomUUID(), status: 'pending' as any });
    await service.assignTrip(trip.id, driverId);

    await expect(service.startTrip(trip.id, driverId)).resolves.toBeNull();
    await service.acceptTrip(trip.id, driverId);
    await expect(service.completeTrip(trip.id, driverId)).resolves.toBeNull();
    await expect(service.startTrip(trip.id, otherDriver)).resolves.toBeNull();

    const starts = await Promise.all([service.startTrip(trip.id, driverId), service.startTrip(trip.id, driverId)]);
    expect(starts.filter(Boolean)).toHaveLength(1);
    expect((await service.findOne(trip.id))?.startedAt).toBeInstanceOf(Date);
    await expect(service.findActiveForDriver(driverId)).resolves.toMatchObject({ status: 'in_progress' });

    await expect(service.completeTrip(trip.id, otherDriver)).resolves.toBeNull();
    await expect(service.completeTrip(trip.id, driverId)).resolves.toMatchObject({ status: 'completed' });
    await expect(service.startTrip(trip.id, driverId)).resolves.toBeNull();
    await expect(service.cancelTrip(trip.id)).resolves.toBeNull();
  });
});
