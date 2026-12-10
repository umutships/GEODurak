import Redis from 'ioredis';
import { QueueService } from './queue.service';
import { QueueEvictionService } from './queue-eviction.service';

/** These tests require a disposable, real Redis database (see README). */
describe('QueueService against real Redis', () => {
  const url = process.env.REDIS_TEST_URL;
  if (!url)
    throw new Error(
      'Set REDIS_TEST_URL to a disposable Redis database to run Redis integration tests.',
    );

  let redis: Redis;
  let replica: Redis;
  let queues: QueueService;
  const stations = new Set<string>();
  const drivers = new Set<string>();
  const trips = new Set<string>();
  const id = () =>
    `it-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  beforeAll(async () => {
    redis = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 2000 });
    await redis.ping();
    queues = new QueueService(redis);
  });

  afterAll(async () => {
    for (const station of stations) {
      await redis.del(`queue:station:${station}`, `queue:sequence:${station}`);
    }
    if (drivers.size) {
      const values = [...drivers];
      await redis
        .zrem(`queue:station:${[...stations].join(',')}`, ...values)
        .catch(() => 0);
      await redis.hdel('queue:driver-station', ...values);
      await redis.hdel('queue:reservations', ...values);
      await redis.hdel('queue:reservation-times', ...values);
      for (const driver of values) await redis.del(`heartbeat:${driver}`);
    }
    await redis.quit();
  });

  it('persists FIFO joins, duplicate joins, station isolation, removal and reorder', async () => {
    const a = id(),
      b = id(),
      c = id(),
      s1 = id(),
      s2 = id();
    stations.add(s1);
    stations.add(s2);
    [a, b, c].forEach((d) => drivers.add(d));
    await expect(queues.join(s1, a)).resolves.toMatchObject({
      joined: true,
      position: 1,
      total: 1,
    });
    await expect(queues.join(s1, b)).resolves.toMatchObject({
      joined: true,
      position: 2,
      total: 2,
    });
    await expect(queues.join(s2, c)).resolves.toMatchObject({
      joined: true,
      position: 1,
      total: 1,
    });
    await expect(queues.join(s1, a)).resolves.toMatchObject({
      joined: false,
      position: 1,
      total: 2,
    });
    expect(await redis.zrange(`queue:station:${s1}`, 0, -1)).toEqual([a, b]);
    expect(await redis.zrange(`queue:station:${s2}`, 0, -1)).toEqual([c]);
    expect(await queues.reorder(s1, [b, a])).toBe(true);
    expect(await redis.zrange(`queue:station:${s1}`, 0, -1)).toEqual([b, a]);
    expect(await queues.remove(b)).toBe(true);
    expect(await redis.hget('queue:driver-station', b)).toBeNull();
    expect(await redis.zrange(`queue:station:${s1}`, 0, -1)).toEqual([a]);
  });

  it('serializes concurrent reservations and releases rejected drivers to the tail', async () => {
    const station = id(),
      first = id(),
      second = id(),
      tripA = id(),
      tripB = id();
    stations.add(station);
    [first, second].forEach((d) => drivers.add(d));
    [tripA, tripB].forEach((t) => trips.add(t));
    await queues.join(station, first);
    await queues.join(station, second);
    const [a, b] = await Promise.all([
      queues.reserveNext(station, tripA),
      queues.reserveNext(station, tripB),
    ]);
    expect(new Set([a, b])).toEqual(new Set([first, second]));
    expect(await redis.hget('queue:reservations', first)).toBe(
      a === first ? tripA : tripB,
    );
    expect(await redis.hget('queue:reservations', second)).toBe(
      a === second ? tripA : tripB,
    );
    expect(await redis.hget('queue:reservation-times', first)).toBeTruthy();
    const rejected = a!;
    const reservation = await redis.hget('queue:reservations', rejected);
    expect(
      await queues.releaseReservation(rejected, reservation!, station, true),
    ).toBe(true);
    expect(await redis.hget('queue:reservation-times', rejected)).toBeNull();
    expect(await redis.zrange(`queue:station:${station}`, 0, -1)).toEqual([
      rejected,
    ]);
    expect(
      await queues.releaseReservation(rejected, reservation!, station, true),
    ).toBe(false);
  });

  it('coordinates independent QueueService instances through Redis and supports fresh snapshots', async () => {
    const station = id(),
      driver = id();
    stations.add(station);
    drivers.add(driver);
    const instanceA = new QueueService(redis);
    replica = redis.duplicate();
    const instanceB = new QueueService(replica);
    const notices: string[] = [];
    const dispatchNotices: string[] = [];
    const subscriber = await instanceA.subscribe((sid) => notices.push(sid));
    const dispatchSubscriber = await instanceA.subscribeDispatch((sid) =>
      dispatchNotices.push(sid),
    );
    try {
      await instanceB.join(station, driver);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(notices).toContain(station);
      expect(dispatchNotices).toContain(station);
      expect(await instanceA.list(station)).toEqual([driver]);
      // Pub/Sub is transient; a reconnecting client obtains current truth by reading Redis.
      expect(await instanceA.list(station)).toEqual(
        await redis.zrange(`queue:station:${station}`, 0, -1),
      );
    } finally {
      await subscriber.quit();
      await dispatchSubscriber.quit();
      await replica.quit();
    }
  });

  it('evicts a queued driver when its heartbeat expires in the subscribed Redis database', async () => {
    const station = id();
    const driver = id();
    stations.add(station);
    drivers.add(driver);
    await queues.join(station, driver);

    const notificationConfig = (await redis.config(
      'GET',
      'notify-keyspace-events',
    )) as string[];
    const notificationEvents = notificationConfig[1];
    expect(notificationEvents).toContain('E');
    expect(notificationEvents).toContain('x');

    const gateway = {
      evictDriver: async (driverId: string) => {
        await queues.remove(driverId);
      },
    };
    const eviction = new QueueEvictionService(redis, gateway as any);
    await eviction.onModuleInit();
    const subscriber = (eviction as any).subscriber as Redis;

    try {
      await redis.set(`heartbeat:${driver}`, 'live', 'EX', 1);
      const deadline = Date.now() + 5000;
      while (
        Date.now() < deadline &&
        (await queues.list(station)).includes(driver)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      expect(await queues.list(station)).not.toContain(driver);
    } finally {
      await subscriber.quit();
    }
  });
});
