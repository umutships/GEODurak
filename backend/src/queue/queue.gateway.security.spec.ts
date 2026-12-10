import { QueueGateway } from './queue.gateway';
import { UserRole } from '../auth/user.entity';
import { Socket } from 'socket.io';

describe('QueueGateway role boundaries', () => {
  const gateway = Object.create(QueueGateway.prototype) as QueueGateway;
  const driverCheck = (client: Socket, driverId: string) =>
    (
      gateway as unknown as {
        requireDriver: (socket: Socket, id: string) => boolean;
      }
    ).requireDriver.call(gateway, client, driverId);
  const adminCheck = (client: Socket) =>
    (
      gateway as unknown as { requireAdmin: (socket: Socket) => boolean }
    ).requireAdmin.call(gateway, client);

  it('does not let passenger identities act as drivers or administrators', () => {
    const client = {
      data: { user: { sub: 'passenger-1', role: UserRole.PASSENGER } },
      emit: jest.fn(),
    } as unknown as Socket;

    expect(driverCheck(client, 'passenger-1')).toBe(false);
    expect(adminCheck(client)).toBe(false);
    expect(client.emit).toHaveBeenCalledTimes(2);
  });

  it('requires the authenticated driver id to match the driver action payload', () => {
    const client = {
      data: { user: { sub: 'driver-1', role: UserRole.DRIVER } },
      emit: jest.fn(),
    } as unknown as Socket;

    expect(driverCheck(client, 'driver-1')).toBe(true);
    expect(driverCheck(client, 'driver-2')).toBe(false);
  });

  it('rejects passenger requests for the unrestricted driver state snapshot', async () => {
    const client = {
      data: { user: { sub: 'passenger-1', role: UserRole.PASSENGER } },
      emit: jest.fn(),
    } as unknown as Socket;

    await gateway.handleGetState(client);
    expect(client.emit).toHaveBeenCalledWith('error', {
      message: 'Passenger sockets cannot access driver state.',
    });
  });

  it('rejects unapproved driver state and location actions', async () => {
    const drivers = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'driver-1', isApproved: false }),
      updateLocation: jest.fn(),
    };
    const scopedGateway = new QueueGateway(
      drivers as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const client = {
      data: { user: { sub: 'driver-1', role: UserRole.DRIVER } },
      emit: jest.fn(),
    } as unknown as Socket;

    await scopedGateway.handleGetState(client);
    await scopedGateway.handleUpdateLocation(
      { driverId: 'driver-1', latitude: 41, longitude: 29 },
      client,
    );

    expect(client.emit).toHaveBeenCalledWith('error', {
      message: 'Hesabınız yönetici onayı bekliyor.',
    });
    expect(drivers.updateLocation).not.toHaveBeenCalled();
  });

  it("limits a driver snapshot to that driver's station", async () => {
    const drivers = {
      getAllWithCoordinates: jest.fn().mockResolvedValue([
        {
          id: 'driver-1',
          stationId: 'station-1',
          name: 'Self',
          licensePlate: 'SELF',
          latitude: 41,
          longitude: 29,
          status: 'available',
        },
        {
          id: 'driver-2',
          stationId: 'station-1',
          name: 'Private Name',
          licensePlate: 'PRIVATE',
          latitude: 40,
          longitude: 28,
          status: 'busy',
        },
        { id: 'driver-3', stationId: 'station-2', status: 'available' },
      ]),
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'driver-1', stationId: 'station-1' }),
    };
    const queues = {
      list: jest.fn().mockResolvedValue(['driver-1', 'driver-2']),
    };
    const scopedGateway = new QueueGateway(
      drivers as any,
      {} as any,
      {} as any,
      {} as any,
      queues as any,
      {} as any,
    );
    const client = {
      data: { user: { sub: 'driver-1', role: UserRole.DRIVER } },
      emit: jest.fn(),
    } as unknown as Socket;

    await (scopedGateway as any).sendState(client);

    expect(client.emit).toHaveBeenCalledWith('stateUpdate', {
      queue: ['driver-1', 'driver-2'],
      drivers: [
        {
          id: 'driver-1',
          stationId: 'station-1',
          name: 'Self',
          licensePlate: 'SELF',
          latitude: 41,
          longitude: 29,
          status: 'available',
        },
        { id: 'driver-2', status: 'busy' },
      ],
    });
    const emittedState = (client.emit as jest.Mock).mock.calls[0][1];
    expect(emittedState.drivers[1]).not.toHaveProperty('latitude');
    expect(emittedState.drivers[1]).not.toHaveProperty('name');
    expect(emittedState.drivers[1]).not.toHaveProperty('licensePlate');
    expect(queues.list).toHaveBeenCalledWith('station-1');
    expect(queues.list).not.toHaveBeenCalledWith('station-2');
  });
});
