import { shouldEnableDevGeofence } from './config/dev-geofence';

describe('development geofence endpoint activation', () => {
  it('does not expose the endpoint because TEST_MODE alone is enabled', () => {
    expect(
      shouldEnableDevGeofence({ NODE_ENV: 'development', TEST_MODE: 'true' }),
    ).toBe(false);
    expect(
      shouldEnableDevGeofence({ NODE_ENV: 'production', TEST_MODE: 'true' }),
    ).toBe(false);
  });

  it('enables it only in test or explicitly protected development mode', () => {
    expect(shouldEnableDevGeofence({ NODE_ENV: 'test' })).toBe(true);
    expect(
      shouldEnableDevGeofence({
        NODE_ENV: 'development',
        DEV_GEOFENCE_ENABLED: 'true',
      }),
    ).toBe(true);
    expect(
      shouldEnableDevGeofence({
        NODE_ENV: 'production',
        DEV_GEOFENCE_ENABLED: 'true',
      }),
    ).toBe(false);
  });
});
