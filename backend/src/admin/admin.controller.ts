import { Controller, Get, Post, Delete, Body, Param, UseGuards, BadRequestException } from '@nestjs/common';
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
    // Create a polygon circle approximation around the center point
    const r = (data.radiusMeters || 100) / 111320; // rough degree conversion
    const lat = data.centerLat;
    const lng = data.centerLng;
    const points: string[] = [];
    for (let i = 0; i <= 32; i++) {
      const angle = (i / 32) * 2 * Math.PI;
      points.push(`${lng + r * Math.cos(angle)} ${lat + r * Math.sin(angle)}`);
    }
    const wkt = `SRID=4326;POLYGON((${points.join(',')}))`;

    return this.stationsService.create({
      name: data.name,
      centerLat: data.centerLat,
      centerLng: data.centerLng,
      radiusMeters: data.radiusMeters || 100,
      geofence: () => `ST_GeomFromEWKT('${wkt}')`,
    } as any);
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
