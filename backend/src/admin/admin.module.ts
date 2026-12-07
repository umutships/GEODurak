import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { DriversModule } from '../drivers/drivers.module';
import { TripsModule } from '../trips/trips.module';
import { StationsModule } from '../stations/stations.module';
import { AuthModule } from '../auth/auth.module';
import { AdminGuard } from '../auth/admin.guard';
import { QueueModule } from '../queue/queue.module';

@Module({
  imports: [DriversModule, TripsModule, StationsModule, AuthModule, QueueModule],
  controllers: [AdminController],
  providers: [AdminGuard],
})
export class AdminModule {}
