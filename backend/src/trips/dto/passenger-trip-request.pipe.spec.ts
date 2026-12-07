import { BadRequestException } from '@nestjs/common';
import { PassengerTripRequestPipe } from './passenger-trip-request.pipe';

describe('PassengerTripRequestPipe', () => {
  const pipe = new PassengerTripRequestPipe();
  const valid = {
    pickupLatitude: 41.01, pickupLongitude: 29.02,
    destinationLatitude: 41.02, destinationLongitude: 29.03,
    pickupAddress: 'Pickup', destinationAddress: 'Destination',
  };

  it('accepts a valid request without station or identity fields', () => {
    expect(pipe.transform(valid, {} as any)).toEqual(expect.objectContaining(valid));
  });

  it.each([
    { ...valid, pickupLatitude: 91 },
    { ...valid, pickupLongitude: NaN },
    { ...valid, driverId: 'driver' },
    { ...valid, passengerId: 'passenger' },
    { ...valid, stationId: 'station' },
    { ...valid, pickupAddress: '  ' },
  ])('rejects invalid coordinates and caller controlled identity/routing fields', input => {
    expect(() => pipe.transform(input, {} as any)).toThrow(BadRequestException);
  });
});
