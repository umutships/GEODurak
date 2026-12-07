import { Module } from '@nestjs/common';
import { QueueGateway } from './queue.gateway';
import { DriversModule } from '../drivers/drivers.module';
import { TripsModule } from '../trips/trips.module';
import { GeofenceModule } from '../geofence/geofence.module';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { QueueService } from './queue.service';
import { QueueEvictionService } from './queue-eviction.service';

@Module({
  imports: [DriversModule, TripsModule, GeofenceModule, AuthModule, RedisModule],
  providers: [QueueGateway, QueueService, QueueEvictionService],
  exports: [QueueService, QueueGateway],
})
export class QueueModule {}
