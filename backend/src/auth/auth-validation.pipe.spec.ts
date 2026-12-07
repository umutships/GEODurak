import { BadRequestException } from '@nestjs/common';
import {
  DriverRegistrationDtoPipe,
  PassengerRegistrationDtoPipe,
} from './dto/auth-validation.pipe';
import { PassengerTripRequestPipe } from '../trips/dto/passenger-trip-request.pipe';

describe('Registration and passenger trip DTO pipes', () => {
  it('accepts passenger identity fields without driver-only fields', () => {
    const dto = new PassengerRegistrationDtoPipe().transform({
      phone: '+905551234567', password: 'secure-passphrase', name: ' Passenger ',
    }, {} as never);
    expect(dto.name).toBe('Passenger');
  });

  it('rejects driver fields on passenger registration and retains driver validation', () => {
    expect(() => new PassengerRegistrationDtoPipe().transform({
      phone: '05551234567', password: 'secure-passphrase', name: 'Passenger',
      licensePlate: '34 ABC 123', stationId: '11111111-1111-4111-8111-111111111111',
    }, {} as never)).toThrow(BadRequestException);

    const driver = new DriverRegistrationDtoPipe().transform({
      phone: '05551234567', password: 'secure-passphrase', name: 'Driver',
      licensePlate: '34 ABC 123', stationId: '11111111-1111-4111-8111-111111111111',
    }, {} as never);
    expect(driver.stationId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('rejects role escalation and arbitrary fields during passenger registration', () => {
    const pipe = new PassengerRegistrationDtoPipe();
    const registration = { phone: '05551234567', password: 'secure-passphrase', name: 'Passenger' };

    expect(() => pipe.transform({ ...registration, role: 'admin' }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...registration, role: 'driver' }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...registration, isAdmin: true }, {} as never)).toThrow(BadRequestException);
  });

  it('rejects malformed UUIDs and values beyond DTO string limits', () => {
    expect(() => new DriverRegistrationDtoPipe().transform({
      phone: '05551234567', password: 'secure-passphrase', name: 'Driver',
      licensePlate: '34 ABC 123', stationId: 'not-a-uuid',
    }, {} as never)).toThrow(BadRequestException);
    expect(() => new PassengerRegistrationDtoPipe().transform({
      phone: '05551234567', password: 'secure-passphrase', name: 'x'.repeat(256),
    }, {} as never)).toThrow(BadRequestException);
  });

  it('accepts valid passenger coordinates and rejects out-of-range or non-numeric values', () => {
    const pipe = new PassengerTripRequestPipe();
    const request = {
      pickupLatitude: 41.01,
      pickupLongitude: 28.97, destinationLatitude: 40.99, destinationLongitude: 29.02,
      pickupAddress: 'Pickup', destinationAddress: 'Destination',
    };
    expect(pipe.transform(request, {} as never).destinationLatitude).toBe(40.99);
    expect(() => pipe.transform({ ...request, pickupLatitude: 91 }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...request, destinationLongitude: '29.02' }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...request, pickupLongitude: undefined }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...request, pickupAddress: 'x'.repeat(256) }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...request, extra: 'passengerId' }, {} as never)).toThrow(BadRequestException);
    expect(() => pipe.transform({ ...request, stationId: '11111111-1111-4111-8111-111111111111' }, {} as never)).toThrow(BadRequestException);
  });
});
