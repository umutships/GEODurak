import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { QueueGateway } from './queue.gateway';
import {
  QueueEvictionService,
  expiredKeyChannel,
} from './queue-eviction.service';

describe('QueueEvictionService', () => {
  it('subscribes to expired events on the Redis client database and evicts heartbeats', async () => {
    const subscriber = new EventEmitter() as EventEmitter & {
      subscribe: jest.Mock;
    };
    subscriber.subscribe = jest.fn().mockResolvedValue(1);
    const redisSubscriber = Object.assign(subscriber, { options: { db: 3 } });
    const redis = { duplicate: jest.fn(() => redisSubscriber) };
    const gateway = { evictDriver: jest.fn().mockResolvedValue(undefined) };
    const service = new QueueEvictionService(
      redis as unknown as Redis,
      gateway as unknown as QueueGateway,
    );

    await service.onModuleInit();
    expect(redisSubscriber.subscribe).toHaveBeenCalledWith(
      '__keyevent@3__:expired',
    );
    subscriber.emit(
      'message',
      '__keyevent@3__:expired',
      'heartbeat:driver-123',
    );
    subscriber.emit('message', '__keyevent@0__:expired', 'heartbeat:wrong-db');
    subscriber.emit('message', '__keyevent@3__:expired', 'unrelated-key');
    expect(gateway.evictDriver).toHaveBeenCalledTimes(1);
    expect(gateway.evictDriver).toHaveBeenCalledWith('driver-123');
    expect(expiredKeyChannel(undefined)).toBe('__keyevent@0__:expired');
  });
});
