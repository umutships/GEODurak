import 'reflect-metadata';
import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../auth/user.entity';
import { Driver, DriverStatus } from '../drivers/driver.entity';
import { Station } from '../stations/station.entity';
import { Trip, TripStatus } from '../trips/trip.entity';

const DEMO_DATABASE_NAME = 'geodurak_demo';
const ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const DRIVER_PASSWORD = process.env.DEMO_DRIVER_PASSWORD;
const demoDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  entities: [User, Driver, Station, Trip],
  synchronize: false,
});

async function seedDemo() {
  if (process.env.NODE_ENV === 'production' || process.env.DEMO_MODE !== 'true') {
    throw new Error('Demo seeding requires DEMO_MODE=true in a non-production environment.');
  }
  if (process.env.DB_NAME !== DEMO_DATABASE_NAME) {
    throw new Error(`Refusing to seed: DB_NAME must be exactly ${DEMO_DATABASE_NAME}.`);
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('Set a unique JWT_SECRET of at least 32 characters for the demo environment.');
  }
  if (!process.env.DB_USER || process.env.DB_USER === 'postgres' || !process.env.DB_PASS) {
    throw new Error('Set dedicated demo database credentials; do not use the postgres superuser.');
  }
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10 || !DRIVER_PASSWORD || DRIVER_PASSWORD.length < 10) {
    throw new Error('Set DEMO_ADMIN_PASSWORD and DEMO_DRIVER_PASSWORD to unique passwords of at least 10 characters in the demo environment.');
  }

  await demoDataSource.initialize();
  try {
    const [users, stations, drivers, trips] = await Promise.all([
      demoDataSource.getRepository(User).count(),
      demoDataSource.getRepository(Station).count(),
      demoDataSource.getRepository(Driver).count(),
      demoDataSource.getRepository(Trip).count(),
    ]);
    if (users + stations + drivers + trips > 0) {
      throw new Error('Demo database is not empty. Seeding stopped to preserve existing data.');
    }

    const stationRepo = demoDataSource.getRepository(Station);
    const driverRepo = demoDataSource.getRepository(Driver);
    const userRepo = demoDataSource.getRepository(User);
    const tripRepo = demoDataSource.getRepository(Trip);
    const stationsToCreate = [
      stationRepo.create({
        id: 'd0000000-0000-4000-8000-000000000001',
        name: '[DEMO] Taksim Square', centerLat: 41.0369, centerLng: 28.9850, radiusMeters: 500,
        geofence: { type: 'Polygon', coordinates: [[[28.975, 41.032], [28.995, 41.032], [28.995, 41.042], [28.975, 41.042], [28.975, 41.032]]] },
      }),
      stationRepo.create({
        id: 'd0000000-0000-4000-8000-000000000002',
        name: '[DEMO] Kadikoy Pier', centerLat: 40.9903, centerLng: 29.0256, radiusMeters: 450,
        geofence: { type: 'Polygon', coordinates: [[[29.016, 40.986], [29.035, 40.986], [29.035, 40.995], [29.016, 40.995], [29.016, 40.986]]] },
      }),
    ];
    await stationRepo.save(stationsToCreate);

    const adminId = 'd0000000-0000-4000-8000-000000000010';
    const driverAccountId = 'd0000000-0000-4000-8000-000000000011';
    await userRepo.save([
      userRepo.create({ id: adminId, phone: '05001234567', passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10), role: UserRole.ADMIN, name: '[DEMO] Admin' }),
      userRepo.create({ id: driverAccountId, phone: '05009876543', passwordHash: await bcrypt.hash(DRIVER_PASSWORD, 10), role: UserRole.DRIVER, name: '[DEMO] Test Driver' }),
    ]);

    await driverRepo.save([
      driverRepo.create({ id: driverAccountId, name: '[DEMO] Test Driver', phone: '05009876543', licensePlate: 'DEMO-001', stationId: stationsToCreate[0].id, status: DriverStatus.AVAILABLE }),
      driverRepo.create({ id: 'd0000000-0000-4000-8000-000000000012', name: '[DEMO] Sample Driver Two', phone: '05009876544', licensePlate: 'DEMO-002', stationId: stationsToCreate[0].id, status: DriverStatus.OFFLINE }),
      driverRepo.create({ id: 'd0000000-0000-4000-8000-000000000013', name: '[DEMO] Sample Driver Three', phone: '05009876545', licensePlate: 'DEMO-003', stationId: stationsToCreate[1].id, status: DriverStatus.AVAILABLE }),
    ]);

    await tripRepo.save([
      tripRepo.create({ id: 'd0000000-0000-4000-8000-000000000020', stationId: stationsToCreate[0].id, customerName: '[DEMO] Sample Rider One', customerPhone: '05001110001', destination: 'Galata Tower (sample trip)', status: TripStatus.PENDING }),
      tripRepo.create({ id: 'd0000000-0000-4000-8000-000000000021', stationId: stationsToCreate[1].id, customerName: '[DEMO] Sample Rider Two', customerPhone: '05001110002', destination: 'Moda Coast (sample trip)', status: TripStatus.ASSIGNED, driverId: 'd0000000-0000-4000-8000-000000000013', assignedAt: new Date() }),
    ]);
    console.log('Demo data created in the isolated geodurak_demo database.');
  } finally {
    await demoDataSource.destroy();
  }
}

seedDemo().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Demo seed failed.');
  process.exitCode = 1;
});
