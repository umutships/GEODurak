import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DriversModule } from './drivers/drivers.module';
import { QueueModule } from './queue/queue.module';
import { StationsModule } from './stations/stations.module';
import { TripsModule } from './trips/trips.module';
import { GeofenceModule } from './geofence/geofence.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { PassengerTripsModule } from './trips/passenger-trips.module';
import { RedisModule } from './redis/redis.module';
import { GeocodeModule } from './geocode/geocode.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { ThrottlerModule } from '@nestjs/throttler';
import { DevGeofenceModule } from './geofence/dev.geofence.module';
import { shouldEnableDevGeofence } from './config/dev-geofence';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.ENV_FILE ?? '.env',
      validate: validateEnvironment,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST', 'localhost'),
        port: configService.get<number>('DB_PORT', 5432),
        username: configService.getOrThrow<string>('DB_USER'),
        password: configService.getOrThrow<string>('DB_PASS'),
        database: configService.getOrThrow<string>('DB_NAME'),
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        synchronize:
          configService.get<string>('DB_SYNC', 'false') === 'true' &&
          configService.get<string>('NODE_ENV') !== 'production',
      }),
      inject: [ConfigService],
    }),
    ScheduleModule.forRoot(),
    RedisModule,
    DriversModule,
    StationsModule,
    TripsModule,
    GeofenceModule,
    QueueModule,
    AdminModule,
    AuthModule,
    PassengerTripsModule,
    GeocodeModule,
    ...(shouldEnableDevGeofence() ? [DevGeofenceModule] : []),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
