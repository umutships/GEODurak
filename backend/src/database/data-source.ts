import { DataSource } from 'typeorm';
import { User } from '../auth/user.entity';
import { Driver } from '../drivers/driver.entity';
import { Station } from '../stations/station.entity';
import { Trip } from '../trips/trip.entity';

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  entities: [User, Driver, Station, Trip],
  migrations: [__dirname + '/migrations/[0-9]*{.ts,.js}'],
  synchronize: false,
  migrationsRun: false,
});
