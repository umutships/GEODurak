import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PassengerGuard } from '../auth/passenger.guard';
import { GeocodeService } from './geocode.service';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('geocode')
@UseGuards(JwtAuthGuard, PassengerGuard, ThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class GeocodeController {
  constructor(private readonly geocoder: GeocodeService) {}

  @Get('search')
  search(@Query('q') q: unknown) {
    if (typeof q !== 'string' || q.trim().length < 3 || q.length > 200) {
      throw new BadRequestException('q must be between 3 and 200 characters.');
    }
    return this.geocoder.search(q.trim());
  }

  @Get('reverse')
  async reverse(@Query('lat') lat: string, @Query('lng') lng: string) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!lat || !lng || !(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
      throw new BadRequestException('lat and lng are invalid.');
    }
    return { place: await this.geocoder.reverse(latitude, longitude) };
  }
}
