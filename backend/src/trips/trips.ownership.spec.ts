import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TripsService } from './trips.service';
import { Trip } from './trip.entity';
import { DriversService } from '../drivers/drivers.service';

describe('TripsService passenger ownership', () => {
  it('looks up trips using both trip id and authenticated passenger id', async () => {
    const storedTrip = { id: 'trip-1', passengerId: 'passenger-a' } as Trip;
    const findOne = jest.fn(async ({ where }: { where: Partial<Trip> }) =>
      where.id === storedTrip.id && where.passengerId === storedTrip.passengerId ? storedTrip : null,
    );
    const service = new TripsService(
      { findOne } as unknown as Repository<Trip>,
      {} as DriversService,
    );

    expect(await service.requirePassengerTrip('passenger-a', 'trip-1')).toBe(storedTrip);
    await expect(service.requirePassengerTrip('passenger-b', 'trip-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenLastCalledWith({ where: { id: 'trip-1', passengerId: 'passenger-b' } });
  });

  it('converts the active passenger uniqueness constraint into a conflict response', async () => {
    const service = new TripsService(
      { create: (data: Partial<Trip>) => data, save: jest.fn().mockRejectedValue({ code: '23505' }) } as unknown as Repository<Trip>,
      {} as DriversService,
    );
    await expect(service.createTrip({ passengerId: 'passenger-a' })).rejects.toMatchObject({ status: 409 });
  });
});
