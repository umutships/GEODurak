import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { QueueModule } from '../queue/queue.module';
import { StationsModule } from '../stations/stations.module';
import { TripsModule } from './trips.module';
import { PassengerTripsController } from './passenger-trips.controller';
import { DriversModule } from '../drivers/drivers.module';

@Module({
  imports: [AuthModule, QueueModule, StationsModule, TripsModule, DriversModule],
  controllers: [PassengerTripsController],
})
export class PassengerTripsModule {}
