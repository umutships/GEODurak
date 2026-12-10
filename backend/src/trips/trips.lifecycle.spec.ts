import { Repository } from 'typeorm';
import { TripsService } from './trips.service';
import { DRIVER_ACTIVE_STATUSES, Trip, TripStatus } from './trip.entity';
import { DriversService } from '../drivers/drivers.service';

function setup(affected: number) {
  const builder: any = {};
  builder.update = jest.fn().mockReturnValue(builder);
  builder.set = jest.fn().mockReturnValue(builder);
  builder.where = jest.fn().mockReturnValue(builder);
  builder.execute = jest.fn().mockResolvedValue({ affected });
  const findOne = jest.fn().mockResolvedValue({ id: 'trip-1' });
  const service = new TripsService(
    { createQueryBuilder: () => builder, findOne } as unknown as Repository<Trip>,
    {} as DriversService,
  );
  return { service, builder, findOne };
}

describe('TripsService trip lifecycle', () => {
  it('starts only an accepted trip of the given driver', async () => {
    const { service, builder } = setup(1);
    await service.startTrip('trip-1', 'driver-1');
    expect(builder.set).toHaveBeenCalledWith(expect.objectContaining({ status: TripStatus.IN_PROGRESS, startedAt: expect.any(Date) }));
    expect(builder.where).toHaveBeenCalledWith(
      expect.any(String),
      { tripId: 'trip-1', driverId: 'driver-1', status: TripStatus.ACCEPTED },
    );
  });

  it('completes only a trip that is in progress', async () => {
    const { service, builder } = setup(1);
    await service.completeTrip('trip-1', 'driver-1');
    expect(builder.where).toHaveBeenCalledWith(
      expect.any(String),
      { tripId: 'trip-1', driverId: 'driver-1', status: TripStatus.IN_PROGRESS },
    );
  });

  it('returns nothing when the conditional update matches no row', async () => {
    const { service, findOne } = setup(0);
    await expect(service.startTrip('trip-1', 'driver-2')).resolves.toBeNull();
    await expect(service.completeTrip('trip-1', 'driver-2')).resolves.toBeNull();
    await expect(service.cancelTrip('trip-1')).resolves.toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('treats a trip in progress as occupying the driver', () => {
    expect(DRIVER_ACTIVE_STATUSES).toEqual([TripStatus.ASSIGNED, TripStatus.ACCEPTED, TripStatus.IN_PROGRESS]);
  });

  it('lets a passenger cancel only their own trip before it starts', async () => {
    const { service, builder } = setup(1);
    await service.cancelPassengerTrip('passenger-1', 'trip-1');
    expect(builder.where).toHaveBeenCalledWith(expect.any(String), {
      tripId: 'trip-1',
      passengerId: 'passenger-1',
      statuses: [TripStatus.PENDING, TripStatus.ASSIGNED, TripStatus.ACCEPTED],
    });
  });
});
