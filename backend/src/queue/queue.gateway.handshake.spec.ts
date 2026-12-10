import { EventEmitter } from 'node:events';
import { QueueGateway } from './queue.gateway';
import { UserRole } from '../auth/user.entity';

describe('QueueGateway handshake authentication', () => {
  const initializedGateway = async (role: UserRole, approved = true) => {
    const strategy = {
      validateSocketToken: jest.fn().mockResolvedValue({
        sub: 'account-1',
        userId: 'account-1',
        phone: '+905551234567',
        role,
      }),
    };
    const drivers = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'account-1', isApproved: approved }),
    };
    const subscriptions = [new EventEmitter(), new EventEmitter()];
    const queues = {
      subscribe: jest.fn().mockResolvedValue(subscriptions[0]),
      subscribeDispatch: jest.fn().mockResolvedValue(subscriptions[1]),
    };
    const driverSubscriber = new EventEmitter() as EventEmitter & {
      subscribe: jest.Mock;
    };
    driverSubscriber.subscribe = jest.fn().mockResolvedValue(1);
    const authSubscriber = new EventEmitter() as EventEmitter & {
      subscribe: jest.Mock;
    };
    authSubscriber.subscribe = jest.fn().mockResolvedValue(1);
    const redis = {
      duplicate: jest
        .fn()
        .mockReturnValueOnce(driverSubscriber)
        .mockReturnValueOnce(authSubscriber),
    };
    const gateway = new QueueGateway(
      drivers as any,
      {} as any,
      {} as any,
      strategy as any,
      queues as any,
      redis as any,
    ) as any;
    gateway.recoverAfterRedisReady = jest.fn();
    let authenticate: (client: any, next: jest.Mock) => Promise<void>;
    const sockets = new Map<string, { disconnect: jest.Mock }>();
    gateway.server = {
      use: (middleware: typeof authenticate) => {
        authenticate = middleware;
      },
      sockets: { sockets },
    };
    await gateway.afterInit();
    return {
      authenticate: authenticate!,
      drivers,
      strategy,
      authSubscriber,
      sockets,
    };
  };

  it('uses the shared database-backed JWT strategy once during handshake', async () => {
    const { authenticate, strategy } = await initializedGateway(UserRole.ADMIN);
    const client: any = {
      id: 'socket-1',
      handshake: { auth: { token: 'signed-token' }, headers: {} },
      data: {},
    };
    const next = jest.fn();

    await authenticate(client, next);

    expect(strategy.validateSocketToken).toHaveBeenCalledTimes(1);
    expect(strategy.validateSocketToken).toHaveBeenCalledWith('signed-token');
    expect(client.data.user).toMatchObject({
      sub: 'account-1',
      role: UserRole.ADMIN,
    });
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects unapproved drivers at handshake rather than querying them per message', async () => {
    const { authenticate, drivers } = await initializedGateway(
      UserRole.DRIVER,
      false,
    );
    const client: any = {
      id: 'socket-1',
      handshake: { auth: { token: 'signed-token' }, headers: {} },
      data: {},
    };
    const next = jest.fn();

    await authenticate(client, next);

    expect(drivers.findOne).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Driver account is not approved' }),
    );
    expect(client.data.user).toBeUndefined();
  });

  it('disconnects an established socket when the account logs out', async () => {
    const { authenticate, authSubscriber, sockets } = await initializedGateway(
      UserRole.ADMIN,
    );
    const client: any = {
      id: 'socket-1',
      handshake: { auth: { token: 'signed-token' }, headers: {} },
      data: {},
    };
    const next = jest.fn();
    const disconnect = jest.fn();

    await authenticate(client, next);
    sockets.set('socket-1', { disconnect });
    authSubscriber.emit('message', 'auth:session-revoked', 'account-1');

    expect(disconnect).toHaveBeenCalledWith(true);
  });
});
