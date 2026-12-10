import { Injectable, OnModuleInit, Inject, Logger } from '@nestjs/common';
import { QueueGateway } from './queue.gateway';
import Redis from 'ioredis';

export function expiredKeyChannel(database: number | undefined): string {
  return `__keyevent@${database ?? 0}__:expired`;
}

@Injectable()
export class QueueEvictionService implements OnModuleInit {
  private readonly logger = new Logger(QueueEvictionService.name);
  private subscriber: Redis;

  constructor(
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly queueGateway: QueueGateway,
  ) {
    // We need a separate connection for subscribing
    this.subscriber = this.redis.duplicate();
  }

  async onModuleInit() {
    try {
      // Redis must be configured with notify-keyspace-events Ex. The channel
      // name carries the logical database (the demo environment uses DB 1).
      const expiredChannel = expiredKeyChannel(this.subscriber.options?.db);
      await this.subscriber.subscribe(expiredChannel);

      this.subscriber.on('message', (channel, message) => {
        if (channel === expiredChannel && message.startsWith('heartbeat:')) {
          const driverId = message.split(':')[1];
          this.logger.warn(
            `Heartbeat expired for driver ${driverId}. Evicting from queue.`,
          );
          this.queueGateway.evictDriver(driverId);
        }
      });
      console.log('Redis Eviction Policy (Heartbeat) listener started.');
    } catch (e) {
      this.logger.error('Failed to initialize Redis Eviction Policy.', e);
    }
  }
}
