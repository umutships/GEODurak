import {
  BadRequestException,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { Inject, Controller, Post, Body, Headers } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import Redis from 'ioredis';
import { RedisModule } from '../redis/redis.module';

@Controller('v1/dev')
export class DevController {
  constructor(
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly config: ConfigService,
  ) {}

  @Post('mock-location')
  async setMockLocation(
    @Body()
    body: {
      driverId: string;
      lat: number;
      lng: number;
      speed?: number;
      heading?: number;
    },
    @Headers('authorization') authorization?: string,
  ) {
    if (process.env.NODE_ENV !== 'test') {
      const expected = this.config.get<string>('DEV_GEOFENCE_TOKEN') ?? '';
      const supplied = authorization?.replace(/^Bearer\s+/i, '') ?? '';
      const expectedBytes = Buffer.from(expected);
      const suppliedBytes = Buffer.from(supplied);
      if (
        expectedBytes.length < 32 ||
        expectedBytes.length !== suppliedBytes.length ||
        !timingSafeEqual(expectedBytes, suppliedBytes)
      ) {
        throw new UnauthorizedException(
          'Development endpoint authorization required.',
        );
      }
    }

    if (
      typeof body?.driverId !== 'string' ||
      !body.driverId.trim() ||
      !Number.isFinite(body.lat) ||
      body.lat < -90 ||
      body.lat > 90 ||
      !Number.isFinite(body.lng) ||
      body.lng < -180 ||
      body.lng > 180
    ) {
      throw new BadRequestException('Invalid mock location.');
    }

    await this.redis.set(
      `mock_loc:${body.driverId}`,
      JSON.stringify({
        lat: body.lat,
        lng: body.lng,
        speed: body.speed,
        heading: body.heading,
        updatedAt: new Date().toISOString(),
      }),
      'EX',
      1800,
    );

    return { success: true };
  }
}

@Module({
  imports: [RedisModule],
  controllers: [DevController],
})
export class DevGeofenceModule {}
