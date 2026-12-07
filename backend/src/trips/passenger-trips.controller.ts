import { Body, Controller, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PassengerGuard } from '../auth/passenger.guard';
import { StationsService } from '../stations/stations.service';
import { QueueGateway } from '../queue/queue.gateway';
import { TripsService } from './trips.service';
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
  listMine(@Req() request: PassengerRequest) {
    return this.trips.findPassengerTrips(request.user.userId);
  }

  @Get(':id')
  async getMine(@Param('id') id: string, @Req() request: PassengerRequest) {
    const trip = await this.trips.findPassengerTrip(request.user.userId, id);
    if (!trip) throw new NotFoundException('Trip not found.');
    return trip;
  }
}
