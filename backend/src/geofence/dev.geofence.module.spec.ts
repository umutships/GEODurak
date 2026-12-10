import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { DevController } from './dev.geofence.module';

describe('DevController mock location', () => {
  const validLocation = { driverId: 'driver-1', lat: 41, lng: 29 };

  afterEach(() => {
    delete process.env.NODE_ENV;
  });

  it('requires a bearer token in development and retains coordinate validation', async () => {
    process.env.NODE_ENV = 'development';
    const redis = { set: jest.fn() };
    const controller = new DevController(
      redis as unknown as Redis,
      new ConfigService({
        DEV_GEOFENCE_TOKEN: 'a-strong-development-token-with-at-least-32-chars',
      }),
    );

    await expect(
      controller.setMockLocation(validLocation),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.setMockLocation(
        { ...validLocation, lat: 91 },
        'Bearer a-strong-development-token-with-at-least-32-chars',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await controller.setMockLocation(
      validLocation,
      'Bearer a-strong-development-token-with-at-least-32-chars',
    );
    expect(redis.set).toHaveBeenCalledWith(
      'mock_loc:driver-1',
      expect.stringContaining('"lat":41'),
      'EX',
      1800,
    );
  });
});
