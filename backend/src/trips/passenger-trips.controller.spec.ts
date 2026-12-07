import { NotFoundException } from '@nestjs/common';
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
    controller = new PassengerTripsController(trips, stations, dispatch);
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
});
