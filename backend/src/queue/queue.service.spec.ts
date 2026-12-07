import { ServiceUnavailableException } from '@nestjs/common';
import { QueueService } from './queue.service';

describe('QueueService Redis operations', () => {
  let redis: any;
  let queues: QueueService;
  beforeEach(() => {
    redis = { status: 'ready', incr: jest.fn().mockResolvedValue(1), eval: jest.fn(), zrank: jest.fn(), zcard: jest.fn(), zrange: jest.fn() };
    queues = new QueueService(redis);
  });

  it('joins once through a single Redis script and returns FIFO position', async () => {
    redis.eval.mockResolvedValueOnce([1, 1]);
    redis.zcard.mockResolvedValueOnce(1);
    await expect(queues.join('station-a', 'driver-a')).resolves.toEqual({ joined: true, position: 1, total: 1 });
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });

  it('returns a driver rank and ordered station members from Redis', async () => {
    redis.zrank.mockResolvedValueOnce(1);
    redis.zrange.mockResolvedValueOnce(['driver-a', 'driver-b']);
    await expect(queues.position('station-a', 'driver-b')).resolves.toBe(2);
    await expect(queues.list('station-a')).resolves.toEqual(['driver-a', 'driver-b']);
  });

  it('fails closed when Redis is disconnected', async () => {
    redis.status = 'reconnecting';
    await expect(queues.list('station-a')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
