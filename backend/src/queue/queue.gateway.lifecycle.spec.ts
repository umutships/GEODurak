import { QueueGateway } from './queue.gateway';
import { UserRole } from '../auth/user.entity';
import { DriverStatus } from '../drivers/driver.entity';
import { TripStatus } from '../trips/trip.entity';

describe('QueueGateway trip lifecycle', () => {
  let gateway: any;
  let drivers: any;
  let trips: any;
  let queues: any;

  const socket = (role: UserRole, sub: string) => ({ id: 's1', data: { user: { sub, role } }, emit: jest.fn() }) as any;

  beforeEach(() => {
    drivers = { findOne: jest.fn(), updateStatus: jest.fn() };
    trips = { startTrip: jest.fn(), completeTrip: jest.fn(), cancelTrip: jest.fn(), findActiveForDriver: jest.fn() };
    queues = { releaseReservation: jest.fn() };
    gateway = new QueueGateway(drivers, trips, {} as any, {} as any, queues, { publish: jest.fn() } as any);
    gateway.server = { to: jest.fn().mockReturnValue({ emit: jest.fn() }), sockets: { sockets: new Map() } };
    gateway.broadcastState = jest.fn();
  });

  it('rejects start requests from another driver, a passenger or an admin', async () => {
    for (const client of [socket(UserRole.DRIVER, 'driver-2'), socket(UserRole.PASSENGER, 'driver-1'), socket(UserRole.ADMIN, 'driver-1')]) {
      await gateway.handleStartTrip({ tripId: 'trip-1', driverId: 'driver-1' }, client);
      expect(client.emit).toHaveBeenCalledWith('error', expect.any(Object));
    }
    expect(trips.startTrip).not.toHaveBeenCalled();
  });

  it('confirms a start to the assigned driver and keeps the reservation', async () => {
    const client = socket(UserRole.DRIVER, 'driver-1');
    const trip = { id: 'trip-1', status: TripStatus.IN_PROGRESS };
    trips.startTrip.mockResolvedValue(trip);
    await gateway.handleStartTrip({ tripId: 'trip-1', driverId: 'driver-1' }, client);
    expect(client.emit).toHaveBeenCalledWith('tripStarted', trip);
    expect(queues.releaseReservation).not.toHaveBeenCalled();
  });

  it('reports an error and changes nothing when completion is not allowed', async () => {
    const client = socket(UserRole.DRIVER, 'driver-1');
    trips.completeTrip.mockResolvedValue(null);
    await gateway.handleCompleteTrip({ tripId: 'trip-1', driverId: 'driver-1' }, client);
    expect(client.emit).toHaveBeenCalledWith('error', expect.any(Object));
    expect(queues.releaseReservation).not.toHaveBeenCalled();
    expect(drivers.updateStatus).not.toHaveBeenCalled();
  });

  it('restores a trip in progress when the driver reconnects', async () => {
    const client = socket(UserRole.DRIVER, 'driver-1');
    const trip = { id: 'trip-1', status: TripStatus.IN_PROGRESS };
    trips.findActiveForDriver.mockResolvedValue(trip);
    await gateway.handleRegister({ driverId: 'driver-1' }, client);
    expect(client.emit).toHaveBeenCalledWith('tripStarted', trip);
  });

  it('frees a busy driver when an administrator cancels the trip', async () => {
    const client = socket(UserRole.ADMIN, 'admin-1');
    trips.cancelTrip.mockResolvedValue({ id: 'trip-1', driverId: 'driver-1', stationId: 'station-1', status: TripStatus.CANCELLED });
    drivers.findOne.mockResolvedValue({ id: 'driver-1', status: DriverStatus.BUSY });
    await gateway.handleCancel({ tripId: 'trip-1' }, client);
    expect(drivers.updateStatus).toHaveBeenCalledWith('driver-1', DriverStatus.AVAILABLE);
  });

  it('blocks a status change while a ride is accepted or in progress', async () => {
    const client = socket(UserRole.DRIVER, 'driver-1');
    trips.findActiveForDriver.mockResolvedValue({ id: 'trip-1', status: TripStatus.IN_PROGRESS });
    await gateway.handleChangeStatus({ driverId: 'driver-1', status: DriverStatus.OFFLINE }, client);
    expect(client.emit).toHaveBeenCalledWith('error', expect.any(Object));
    expect(drivers.updateStatus).not.toHaveBeenCalled();
  });

  it('keeps an unapproved driver out of the queue', async () => {
    const client = socket(UserRole.DRIVER, 'driver-1');
    drivers.findOne.mockResolvedValue({ id: 'driver-1', isApproved: false, stationId: 's', isInsideGeofence: true, status: DriverStatus.AVAILABLE });
    queues.join = jest.fn();
    await gateway.handleJoinQueue({ driverId: 'driver-1' }, client);
    expect(client.emit).toHaveBeenCalledWith('error', expect.any(Object));
    expect(queues.join).not.toHaveBeenCalled();
  });
});
