import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';

const JOIN = `local existing=redis.call('HGET',KEYS[2],ARGV[1]); if existing then return {0,existing} end; redis.call('ZADD',KEYS[1],ARGV[2],ARGV[1]); redis.call('HSET',KEYS[2],ARGV[1],ARGV[3]); redis.call('PUBLISH',KEYS[3],ARGV[3]); redis.call('PUBLISH',KEYS[4],ARGV[3]); return {1,redis.call('ZRANK',KEYS[1],ARGV[1])+1}`;
const REMOVE = `local station=redis.call('HGET',KEYS[1],ARGV[1]); if not station then return 0 end; redis.call('ZREM',ARGV[2]..station,ARGV[1]); redis.call('HDEL',KEYS[1],ARGV[1]); redis.call('PUBLISH',KEYS[2],station); return 1`;
const RESERVE = `local ids=redis.call('ZRANGE',KEYS[1],0,0); if #ids==0 then return nil end; local id=ids[1]; redis.call('ZREM',KEYS[1],id); redis.call('HDEL',KEYS[3],id); if redis.call('HEXISTS',KEYS[2],id)==1 then redis.call('PUBLISH',KEYS[4],ARGV[2]); return 'BUSY' end; local now=redis.call('TIME'); local stamp=now[1]*1000+math.floor(now[2]/1000); redis.call('HSET',KEYS[2],id,ARGV[1]); redis.call('HSET',KEYS[5],id,stamp); redis.call('PUBLISH',KEYS[4],ARGV[2]); return id`;
const REORDER = `local count=tonumber(ARGV[#ARGV]); local station=ARGV[#ARGV-1]; local n=redis.call('ZCARD',KEYS[1]); if n ~= count then return 0 end; local seen={}; for i=1,count do local id=ARGV[i]; if not redis.call('ZSCORE',KEYS[1],id) or seen[id] then return 0 end; seen[id]=true end; redis.call('DEL',KEYS[1]); for i=1,count do redis.call('ZADD',KEYS[1],i,ARGV[i]) end; redis.call('PUBLISH',KEYS[2],station); return 1`;

@Injectable()
export class QueueService {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}
  private key(stationId: string) { return `queue:station:${stationId}`; }
  private membership = 'queue:driver-station';
  private reservations = 'queue:reservations';
  private reservationTimes = 'queue:reservation-times';
  private events = 'queue:events';
  private dispatchEvents = 'queue:dispatch-events';
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try { if (this.redis.status !== 'ready') throw new Error('Redis unavailable'); return await fn(); }
    catch { throw new ServiceUnavailableException('Queue service is temporarily unavailable'); }
  }
  async join(stationId: string, driverId: string): Promise<{ joined: boolean; position: number; total: number }> {
    return this.run(async () => {
      const seq = await this.redis.incr(`queue:sequence:${stationId}`);
      const r = await this.redis.eval(JOIN, 4, this.key(stationId), this.membership, this.events, this.dispatchEvents, driverId, seq, stationId) as [number, string];
      // A driver may already be queued at a different station. The script
      // returns that station as the second value; never rank them in this one.
      const rank = r[0] ? Number(r[1]) - 1 : r[1] === stationId
        ? await this.redis.zrank(this.key(stationId), driverId)
        : null;
      const position = rank === null ? 0 : Number(rank) + 1;
      return { joined: !!r[0], position: Number.isFinite(position) ? position : 0, total: await this.redis.zcard(this.key(stationId)) };
    });
  }
  async leave(driverId: string): Promise<boolean> { return this.run(async () => Number(await this.redis.eval(REMOVE, 2, this.membership, this.events, driverId, 'queue:station:')) === 1); }
  async position(stationId: string, driverId: string): Promise<number> { return this.run(async () => { const n = await this.redis.zrank(this.key(stationId), driverId); return n === null ? 0 : n + 1; }); }
  async list(stationId: string): Promise<string[]> { return this.run(() => this.redis.zrange(this.key(stationId), 0, -1)); }
  async reorder(stationId: string, ids: string[]): Promise<boolean> { return this.run(async () => Number(await this.redis.eval(REORDER, 2, this.key(stationId), this.events, ...ids, stationId, ids.length)) === 1); }
  async remove(driverId: string): Promise<boolean> { return this.leave(driverId); }
  async reservationsSnapshot(): Promise<Record<string, string>> { return this.run(() => this.redis.hgetall(this.reservations)); }
  async reservationTimesSnapshot(): Promise<Record<string, string>> { return this.run(() => this.redis.hgetall(this.reservationTimes)); }
  async ensureReservation(driverId: string, tripId: string): Promise<boolean> {
    return this.run(async () => Number(await this.redis.eval(
      `local current=redis.call('HGET',KEYS[1],ARGV[1]); if current and current~=ARGV[2] then return 0 end; local now=redis.call('TIME'); if not current then redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) end; if not redis.call('HGET',KEYS[2],ARGV[1]) then redis.call('HSET',KEYS[2],ARGV[1],now[1]*1000+math.floor(now[2]/1000)) end; return 1`,
      2, this.reservations, this.reservationTimes, driverId, tripId,
    )) === 1);
  }
  async clearReservation(driverId: string, tripId: string): Promise<boolean> { return this.run(async () => Number(await this.redis.eval(`if redis.call('HGET',KEYS[1],ARGV[1])~=ARGV[2] then return 0 end; redis.call('HDEL',KEYS[2],ARGV[1]); redis.call('HDEL',KEYS[3],ARGV[1]); return 1`, 3, this.reservations, this.reservationTimes, driverId, tripId)) === 1); }
  async reserveNext(stationId: string, tripId: string): Promise<string | null> { return this.run(async () => { for (let i = 0; i < 100; i++) { const id = await this.redis.eval(RESERVE, 5, this.key(stationId), this.reservations, this.membership, this.events, this.reservationTimes, tripId, stationId); if (!id) return null; if (id !== 'BUSY') return String(id); } return null; }); }
  async releaseReservation(driverId: string, tripId: string, stationId: string, requeue: boolean): Promise<boolean> {
    return this.run(async () => {
      const script = `if redis.call('HGET',KEYS[1],ARGV[1])~=ARGV[2] then return 0 end; redis.call('HDEL',KEYS[1],ARGV[1]); redis.call('HDEL',KEYS[7],ARGV[1]); if ARGV[4]=='1' then local score=redis.call('INCR',KEYS[3]); redis.call('ZADD',KEYS[2],score,ARGV[1]); redis.call('HSET',KEYS[4],ARGV[1],ARGV[3]); redis.call('PUBLISH',KEYS[6],ARGV[3]) end; redis.call('PUBLISH',KEYS[5],ARGV[3]); return 1`;
      return Number(await this.redis.eval(script, 7, this.reservations, this.key(stationId), `queue:sequence:${stationId}`, this.membership, this.events, this.dispatchEvents, this.reservationTimes, driverId, tripId, stationId, requeue ? '1' : '0')) === 1;
    });
  }
  async subscribe(handler: (stationId: string) => void): Promise<Redis> { const sub = this.redis.duplicate(); await sub.subscribe(this.events); sub.on('message', (_channel, stationId) => handler(stationId)); return sub; }
  async subscribeDispatch(handler: (stationId: string) => void): Promise<Redis> { const sub = this.redis.duplicate(); await sub.subscribe(this.dispatchEvents); sub.on('message', (_channel, stationId) => handler(stationId)); return sub; }
  async notifyStationReady(stationId: string): Promise<void> { await this.run(() => this.redis.publish(this.dispatchEvents, stationId).then(() => undefined)); }
}
