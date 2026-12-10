import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PassengerTripsController } from './passenger-trips.controller';

describe('PassengerTripsController', () => {
  const body = {
    pickupLatitude: 41, pickupLongitude: 29,
    destinationLatitude: 42, destinationLongitude: 30,
    pickupAddress: 'pickup', destinationAddress: 'destination',
  };
  let trips: any;
  let stations: any;
  let dispatch: any;
  let controller: PassengerTripsController;

  beforeEach(() => {
    trips = { createTrip: jest.fn().mockResolvedValue({ id: 'trip-1', status: 'pending' }), findOne: jest.fn().mockResolvedValue({ id: 'trip-1' }), findPassengerTrips: jest.fn(), findPassengerTrip: jest.fn() };
    stations = { findServingPickup: jest.fn().mockResolvedValue([{ id: 'station-1' }]) };
    dispatch = { dispatchExistingTrip: jest.fn().mockResolvedValue(undefined), stationHasAvailableDriver: jest.fn().mockResolvedValue(false) };
    controller = new PassengerTripsController(trips, stations, dispatch, {} as any);
  });

  it('selects the station and derives passenger identity only from authenticated user', async () => {
    await controller.create(body as any, { user: { userId: 'passenger-1' } } as any);
    expect(trips.createTrip).toHaveBeenCalledWith(expect.objectContaining({ stationId: 'station-1', passengerId: 'passenger-1' }));
    expect(dispatch.dispatchExistingTrip).toHaveBeenCalledWith('trip-1', 'station-1');
  });

  it('creates no trip if no station can serve the pickup', async () => {
    stations.findServingPickup.mockResolvedValue([]);
    await expect(controller.create(body as any, { user: { userId: 'passenger-1' } } as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(trips.createTrip).not.toHaveBeenCalled();
  });

  it('chooses the first candidate with an online queued driver, keeping candidate order deterministic', async () => {
    stations.findServingPickup.mockResolvedValue([{ id: 'nearby' }, { id: 'available' }, { id: 'farther' }]);
    dispatch.stationHasAvailableDriver.mockImplementation(async (id: string) => id === 'available');
    await controller.create(body as any, { user: { userId: 'passenger-1' } } as any);
    expect(trips.createTrip).toHaveBeenCalledWith(expect.objectContaining({ stationId: 'available' }));
    expect(dispatch.stationHasAvailableDriver.mock.calls.map((call: any[]) => call[0])).toEqual(['nearby', 'available']);
  });

  it('keeps the nearest eligible station when there are no available drivers', async () => {
    stations.findServingPickup.mockResolvedValue([{ id: 'nearest' }, { id: 'next' }]);
    dispatch.stationHasAvailableDriver.mockResolvedValue(false);
    await controller.create(body as any, { user: { userId: 'passenger-1' } } as any);
    expect(trips.createTrip).toHaveBeenCalledWith(expect.objectContaining({ stationId: 'nearest' }));
    expect(dispatch.dispatchExistingTrip).toHaveBeenCalled();
  });

  it('preserves a pending request when Redis dispatch fails', async () => {
    dispatch.dispatchExistingTrip.mockRejectedValue(new Error('Redis down'));
    trips.removePendingTrip = jest.fn().mockResolvedValue(undefined);
    await expect(controller.create(body as any, { user: { userId: 'passenger-1' } } as any)).rejects.toThrow('Redis down');
    expect(trips.removePendingTrip).not.toHaveBeenCalled();
  });

  it('filters list and detail reads by the authenticated passenger', async () => {
    const request = { user: { userId: 'passenger-1' } } as any;
    controller.listMine(request);
    expect(trips.findPassengerTrips).toHaveBeenCalledWith('passenger-1');
    trips.findPassengerTrip.mockResolvedValue(null);
    await expect(controller.getMine('trip-2', request)).rejects.toBeInstanceOf(NotFoundException);
    expect(trips.findPassengerTrip).toHaveBeenCalledWith('passenger-1', 'trip-2');
  });

  it('lists nearby taxis only for valid coordinates', async () => {
    const drivers = { findNearbyAvailable: jest.fn().mockResolvedValue([{ latitude: 41.037, longitude: 28.985 }]) };
    const nearby = new PassengerTripsController(trips, stations, dispatch, drivers as any);
    await expect(nearby.nearbyDrivers('41.0369', '28.985')).resolves.toEqual([{ latitude: 41.037, longitude: 28.985 }]);
    expect(drivers.findNearbyAvailable).toHaveBeenCalledWith(41.0369, 28.985);
    await expect(nearby.nearbyDrivers('abc', '28.985')).rejects.toBeInstanceOf(BadRequestException);
    await expect(nearby.nearbyDrivers('91', '28.985')).rejects.toBeInstanceOf(BadRequestException);
    await expect(nearby.nearbyDrivers(undefined as any, undefined as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('shares the driver position only while the ride is open', async () => {
    const drivers = { findOne: jest.fn().mockResolvedValue({ name: 'A', licensePlate: 'P', phone: '1', location: { coordinates: [29, 41] } }) };
    const withDrivers = new PassengerTripsController(trips, stations, dispatch, drivers as any);
    trips.findPassengerTrips.mockResolvedValue([
      { id: 't1', driverId: 'd', status: 'in_progress' },
      { id: 't2', driverId: 'd', status: 'completed' },
      { id: 't3', driverId: 'd', status: 'assigned' },
    ]);
    const [open, done, offered] = (await withDrivers.listMine({ user: { userId: 'p' } } as any)) as any[];
    expect(open.driver).toEqual({ name: 'A', licensePlate: 'P', latitude: 41, longitude: 29 });
    expect(done.driver).toEqual({ name: 'A', licensePlate: 'P' });
    expect(offered).toEqual({ id: 't3', driverId: 'd', status: 'assigned' });
  });
});
