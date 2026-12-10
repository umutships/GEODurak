import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PassengerGuard } from '../auth/passenger.guard';
import { StationsService } from '../stations/stations.service';
import { QueueGateway } from '../queue/queue.gateway';
import { TripsService } from './trips.service';
import { DriversService } from '../drivers/drivers.service';
import { Trip, TripStatus } from './trip.entity';
import { PassengerTripRequestPipe } from './dto/passenger-trip-request.pipe';
import { PassengerTripRequestDto } from './dto/passenger-trip-request.dto';

type PassengerRequest = Request & { user: { userId: string } };

@Controller('passenger/trips')
@UseGuards(JwtAuthGuard, PassengerGuard)
export class PassengerTripsController {
  constructor(
    private readonly trips: TripsService,
    private readonly stations: StationsService,
    private readonly dispatch: QueueGateway,
    private readonly drivers: DriversService,
  ) {}

  @Post()
  async create(@Body(new PassengerTripRequestPipe()) body: PassengerTripRequestDto, @Req() request: PassengerRequest) {
    const candidates = await this.stations.findServingPickup(body.pickupLatitude, body.pickupLongitude);
    const station = await this.selectAvailableStation(candidates);
    if (!station) throw new NotFoundException('No taxi station serves the pickup location.');

    const trip = await this.trips.createTrip({ ...body, stationId: station.id, passengerId: request.user.userId });
    // Keep the persisted request even if Redis is temporarily unavailable.
    // Dispatch failures still surface as errors, but never erase passenger intent.
    await this.dispatch.dispatchExistingTrip(trip.id, station.id);
    return this.trips.findOne(trip.id);
  }

  private async selectAvailableStation(candidates: Awaited<ReturnType<StationsService['findServingPickup']>>) {
    for (const candidate of candidates) {
      if (await this.dispatch.stationHasAvailableDriver(candidate.id)) return candidate;
    }
    return candidates[0];
  }

  @Get()
  async listMine(@Req() request: PassengerRequest) {
    const trips = (await this.trips.findPassengerTrips(request.user.userId)) ?? [];
    return Promise.all(trips.map((trip) => this.withDriver(trip)));
  }

  /** Available taxis around a point (anonymous, rounded positions) for the passenger map. */
  @Get('nearby-drivers')
  async nearbyDrivers(@Query('lat') lat: string, @Query('lng') lng: string) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (lat === undefined || lng === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new BadRequestException('lat and lng must be valid coordinates.');
    }
    return this.drivers.findNearbyAvailable(latitude, longitude);
  }

  @Get(':id')
  async getMine(@Param('id') id: string, @Req() request: PassengerRequest) {
    const trip = await this.trips.findPassengerTrip(request.user.userId, id);
    if (!trip) throw new NotFoundException('Trip not found.');
    return this.withDriver(trip);
  }

  @Post(':id/cancel')
  async cancel(@Param('id') id: string, @Req() request: PassengerRequest) {
    const trip = await this.trips.cancelPassengerTrip(request.user.userId, id);
    if (!trip) {
      await this.trips.requirePassengerTrip(request.user.userId, id);
      throw new ConflictException('This trip can no longer be cancelled.');
    }
    await this.dispatch.releaseCancelledTrip(trip);
    return trip;
  }

  /** Name and plate once accepted; live position only while the ride is open. */
  private async withDriver(trip: Trip) {
    if (!trip.driverId || ![TripStatus.ACCEPTED, TripStatus.IN_PROGRESS, TripStatus.COMPLETED].includes(trip.status)) return trip;
    const driver = await this.drivers.findOne(trip.driverId);
    if (!driver) return { ...trip, driver: null };
    const live = trip.status !== TripStatus.COMPLETED && driver.location?.coordinates;
    return {
      ...trip,
      driver: {
        name: driver.name,
        licensePlate: driver.licensePlate,
        ...(live ? { longitude: live[0], latitude: live[1] } : {}),
      },
    };
  }
}
