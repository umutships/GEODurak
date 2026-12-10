import { Controller, Get, Post, Delete, Body, Param, UseGuards, BadRequestException, NotFoundException, ParseUUIDPipe } from '@nestjs/common';
import { DriversService } from '../drivers/drivers.service';
import { TripsService } from '../trips/trips.service';
import { StationsService } from '../stations/stations.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../auth/admin.guard';
import { QueueGateway } from '../queue/queue.gateway';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private driversService: DriversService,
    private tripsService: TripsService,
    private stationsService: StationsService,
    private queueGateway: QueueGateway,
  ) {}

  @Get('drivers')
  async getAllDrivers() {
    return this.driversService.getAllWithCoordinates();
  }

  @Get('drivers/all')
  async getAllDriversFull() {
    return this.driversService.findAll();
  }

  @Post('drivers/:id/approve')
  async approveDriver(@Param('id', ParseUUIDPipe) id: string) {
    if (!(await this.driversService.approve(id))) throw new NotFoundException('Driver not found.');
    return { approved: true };
  }

  @Get('stations')
  async getAllStations() {
    return this.stationsService.findAll();
  }

  @Post('stations')
  async createStation(@Body() data: { name: string; centerLat: number; centerLng: number; radiusMeters?: number }) {
    if (
      typeof data?.name !== 'string' || !data.name.trim() ||
      typeof data.centerLat !== 'number' || !Number.isFinite(data.centerLat) || data.centerLat < -90 || data.centerLat > 90 ||
      typeof data.centerLng !== 'number' || !Number.isFinite(data.centerLng) || data.centerLng < -180 || data.centerLng > 180 ||
      (data.radiusMeters !== undefined && (typeof data.radiusMeters !== 'number' || !Number.isFinite(data.radiusMeters) || data.radiusMeters <= 0 || data.radiusMeters > 100_000))
    ) {
      throw new BadRequestException('Station name, coordinates, or radius are invalid.');
    }
    // Polygon approximation of a circle. A degree of longitude shrinks with latitude.
    const radius = data.radiusMeters || 100;
    const latRadius = radius / 111320;
    const lngRadius = latRadius / Math.max(Math.cos((data.centerLat * Math.PI) / 180), 0.01);
    const ring = Array.from({ length: 32 }, (_, i) => {
      const angle = (i / 32) * 2 * Math.PI;
      return [data.centerLng + lngRadius * Math.cos(angle), data.centerLat + latRadius * Math.sin(angle)];
    });
    ring.push(ring[0]);

    return this.stationsService.create({
      name: data.name.trim(),
      centerLat: data.centerLat,
      centerLng: data.centerLng,
      radiusMeters: Math.round(radius),
      geofence: { type: 'Polygon', coordinates: [ring] },
    });
  }

  @Get('trips')
  async getAllTrips() {
    return this.tripsService.findAll();
  }

  @Get('trips/today')
  async getTodayTrips() {
    return this.tripsService.getTodayTrips();
  }

  @Get('trips/hourly')
  async getHourlyStats() {
    return this.tripsService.getHourlyStats();
  }

  @Post('trips')
  async createTrip(@Body() data: { stationId: string; customerName?: string; customerPhone?: string; destination?: string }) {
    return this.queueGateway.createAndAssignTrip(data);
  }

  @Delete('drivers/:id/queue')
  async removeDriverFromQueue(@Param('id') id: string) {
    return { message: 'Use WebSocket admin:removeFromQueue event for real-time queue management' };
  }

  @Delete('drivers/:id')
  async deleteDriver(@Param('id') id: string) {
    return this.driversService.remove(id);
  }

  @Delete('trips/:id')
  async deleteTrip(@Param('id') id: string) {
    return this.tripsService.remove(id);
  }
}
