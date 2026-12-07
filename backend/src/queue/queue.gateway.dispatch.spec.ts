import { QueueGateway } from './queue.gateway';
import { DriverStatus } from '../drivers/driver.entity';
import { TripStatus } from '../trips/trip.entity';

describe('QueueGateway passenger dispatch', () => {
  let gateway: QueueGateway;
  let drivers: any;
  let trips: any;
  let queues: any;
  let redis: any;

  beforeEach(() => {
    drivers = { findOne: jest.fn() };
    trips = {
      findPendingForStation: jest.fn(), findPending: jest.fn().mockResolvedValue([]),
      findAssigned: jest.fn().mockResolvedValue([]), findActiveTrips: jest.fn().mockResolvedValue([]),
      findActiveForDriver: jest.fn().mockResolvedValue(null), findOne: jest.fn(),
      assignTrip: jest.fn(), unassignTrip: jest.fn(),
    };
    queues = {
      list: jest.fn(), reservationsSnapshot: jest.fn().mockResolvedValue({}), reserveNext: jest.fn(),
      reservationTimesSnapshot: jest.fn().mockResolvedValue({}),
      ensureReservation: jest.fn().mockResolvedValue(true),
      releaseReservation: jest.fn().mockResolvedValue(true), clearReservation: jest.fn(),
    };
    redis = { exists: jest.fn().mockResolvedValue(1), publish: jest.fn() };
    gateway = new QueueGateway(drivers, trips, {} as any, {} as any, queues, redis) as any;
    (gateway as any).server = { to: jest.fn().mockReturnValue({ emit: jest.fn() }), sockets: { sockets: new Map() } };
  });

  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it('only considers queued, unreserved, live drivers eligible', async () => {
    queues.list.mockResolvedValue(['driver-1']);
    queues.reservationsSnapshot.mockResolvedValue({});
    drivers.findOne.mockResolvedValue({ stationId: 'station-1', status: DriverStatus.AVAILABLE, isInsideGeofence: true });
    await expect(gateway.stationHasAvailableDriver('station-1')).resolves.toBe(true);
    expect(redis.exists).toHaveBeenCalledWith('heartbeat:driver-1');
    queues.reservationsSnapshot.mockResolvedValue({ 'driver-1': 'trip-active' });
    await expect(gateway.stationHasAvailableDriver('station-1')).resolves.toBe(false);
  });

  it('dispatches pending trips in FIFO order when a driver becomes available', async () => {
    jest.useFakeTimers();
    const pending = [
      { id: 'trip-1', stationId: 'station-1', status: TripStatus.PENDING },
      { id: 'trip-2', stationId: 'station-1', status: TripStatus.PENDING },
    ];
    trips.findPendingForStation.mockResolvedValue(pending);
    queues.reserveNext.mockResolvedValueOnce('driver-1').mockResolvedValueOnce('driver-2').mockResolvedValue(null);
    drivers.findOne.mockImplementation(async (id: string) => ({ id, stationId: 'station-1', status: DriverStatus.AVAILABLE, isInsideGeofence: true }));
    trips.assignTrip.mockImplementation(async (tripId: string, driverId: string) => ({ ...pending.find((trip) => trip.id === tripId), driverId, status: TripStatus.ASSIGNED }));

    await gateway.dispatchPendingTripsForStation('station-1');

    expect(trips.assignTrip.mock.calls).toEqual([['trip-1', 'driver-1'], ['trip-2', 'driver-2']]);
  });

  it('keeps FIFO when a newly created passenger trip enters dispatch', async () => {
    jest.useFakeTimers();
    const pending = [
      { id: 'older', stationId: 'station-1', status: TripStatus.PENDING },
      { id: 'newer', stationId: 'station-1', status: TripStatus.PENDING },
    ];
    trips.findPendingForStation.mockResolvedValue(pending);
    queues.reserveNext.mockResolvedValueOnce('driver-1').mockResolvedValueOnce('driver-2').mockResolvedValue(null);
    drivers.findOne.mockImplementation(async (id: string) => ({ id, stationId: 'station-1', status: DriverStatus.AVAILABLE, isInsideGeofence: true }));
    trips.assignTrip.mockImplementation(async (tripId: string, driverId: string) => ({ ...pending.find((trip) => trip.id === tripId), driverId, status: TripStatus.ASSIGNED }));

    await gateway.dispatchExistingTrip('newer', 'station-1');

    expect(trips.assignTrip.mock.calls).toEqual([['older', 'driver-1'], ['newer', 'driver-2']]);
  });

  it('restores an accepted trip reservation during recovery', async () => {
    const accepted = { id: 'trip-active', driverId: 'driver-1', status: TripStatus.ACCEPTED };
    trips.findActiveTrips.mockResolvedValue([accepted]);

    await (gateway as any).recoverAssignments();

    expect(queues.ensureReservation).toHaveBeenCalledWith('driver-1', 'trip-active');
  });

  it('rechecks pending trips during Redis-ready recovery', async () => {
    trips.findPending.mockResolvedValue([{ id: 'pending-1', stationId: 'station-1' }]);
    const dispatch = jest.spyOn(gateway, 'dispatchPendingTripsForStation').mockResolvedValue(undefined);

    await (gateway as any).recoverAfterRedisReady();

    expect(dispatch).toHaveBeenCalledWith('station-1');
  });

  it('requeues an old orphan reservation for a still-pending trip', async () => {
    queues.reservationsSnapshot.mockResolvedValue({ 'driver-1': 'trip-1' });
    queues.reservationTimesSnapshot.mockResolvedValue({ 'driver-1': String(Date.now() - 120000) });
    trips.findOne.mockResolvedValue({ id: 'trip-1', stationId: 'station-1', status: TripStatus.PENDING });
    trips.findActiveForDriver.mockResolvedValue(null);
    drivers.findOne.mockResolvedValue({ id: 'driver-1', stationId: 'station-1' });

    await (gateway as any).reconcileStaleReservations();

    expect(queues.releaseReservation).toHaveBeenCalledWith('driver-1', 'trip-1', 'station-1', true);
  });

  it('does not unassign a trip if Redis reservation cleanup fails', async () => {
    trips.findOne.mockResolvedValue({ id: 'trip-1', driverId: 'driver-1', stationId: 'station-1', status: TripStatus.ASSIGNED });
    queues.clearReservation.mockRejectedValue(new Error('Redis down'));

    await expect((gateway as any).reassign('trip-1', 'driver-1')).rejects.toThrow('Redis down');

    expect(trips.unassignTrip).not.toHaveBeenCalled();
  });

  it('uses the conditional database transition to prevent duplicate assignments across retry handlers', async () => {
    jest.useFakeTimers();
    const trip = { id: 'trip-1', stationId: 'station-1', status: TripStatus.PENDING };
    trips.findPendingForStation.mockResolvedValue([trip]);
    queues.reserveNext.mockResolvedValueOnce('driver-1').mockResolvedValueOnce('driver-2').mockResolvedValue(null);
    drivers.findOne.mockImplementation(async (id: string) => ({ id, stationId: 'station-1', status: DriverStatus.AVAILABLE, isInsideGeofence: true }));
    let assigned = false;
    trips.assignTrip.mockImplementation(async (tripId: string, driverId: string) => {
      if (assigned) return null;
      assigned = true;
      return { ...trip, driverId, status: TripStatus.ASSIGNED };
    });

    await Promise.all([
      gateway.dispatchPendingTripsForStation('station-1'),
      gateway.dispatchPendingTripsForStation('station-1'),
    ]);

    expect(trips.assignTrip).toHaveBeenCalledTimes(2);
    expect(queues.releaseReservation).toHaveBeenCalledWith(expect.any(String), 'trip-1', 'station-1', true);
    expect(assigned).toBe(true);
  });
});
