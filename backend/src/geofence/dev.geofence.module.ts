import { BadRequestException, Module } from '@nestjs/common';
import { Inject, Controller, Post, Body } from '@nestjs/common';
import Redis from 'ioredis';
import { RedisModule } from '../redis/redis.module';

@Controller('v1/dev')
class DevController {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  @Post('mock-location')
  async setMockLocation(@Body() body: { driverId: string; lat: number; lng: number; speed?: number; heading?: number }) {
    if (
      typeof body?.driverId !== 'string' || !body.driverId.trim()
      || !Number.isFinite(body.lat) || body.lat < -90 || body.lat > 90
      || !Number.isFinite(body.lng) || body.lng < -180 || body.lng > 180
    ) {
      throw new BadRequestException('Invalid mock location.');
    }

    await this.redis.set(`mock_loc:${body.driverId}`, JSON.stringify({
      lat: body.lat,
      lng: body.lng,
      speed: body.speed,
      heading: body.heading,
      updatedAt: new Date().toISOString(),
    }), 'EX', 1800);

    return { success: true };
  }
}

@Module({
  imports: [RedisModule],
  controllers: [DevController],
})
export class DevGeofenceModule {}
