import { Controller, Post, Body, Inject, UseGuards, Request, UnauthorizedException } from '@nestjs/common';
import Redis from 'ioredis';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('driver')
@UseGuards(JwtAuthGuard)
export class HeartbeatController {
  constructor(
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  @Post('heartbeat')
  async heartbeat(@Body() body: { driverId: string }, @Request() request: any) {
    if (!body.driverId) return { success: false };
    if (request.user?.role !== 'driver' || request.user.userId !== body.driverId) {
      throw new UnauthorizedException('Driver identity does not match authenticated user.');
    }

    const wasAlive = await this.redis.exists(`heartbeat:${body.driverId}`);
    const stationId = wasAlive ? null : await this.redis.hget('queue:driver-station', body.driverId);
    // Set TTL to 60 seconds. If no heartbeat received in 60s, it expires.
    await this.redis.set(`heartbeat:${body.driverId}`, Date.now().toString(), 'EX', 60);
    // Only a missing-to-live transition is a dispatch signal; routine heartbeats
    // must not cause repeated pending-trip scans.
    if (stationId) await this.redis.publish('queue:dispatch-events', stationId);

    return { success: true };
  }
}
