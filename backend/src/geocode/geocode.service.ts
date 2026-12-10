import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export interface Place { address: string; latitude: number; longitude: number }

const MIN_INTERVAL_MS = 1100; // Public Nominatim allows at most one request per second.
const MAX_CACHE = 500;

/** Server-side Nominatim client so identification, caching and throttling live in one place.
 * Set GEOCODER_URL to another instance, or to "off" to disable. */
@Injectable()
export class GeocodeService {
  private readonly cache = new Map<string, Place[]>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequest = 0;
  private waiting = 0;

  async search(query: string): Promise<Place[]> {
    const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5', countrycodes: 'tr' });
    return this.lookup(`search?${params}`);
  }

  async reverse(latitude: number, longitude: number): Promise<Place | null> {
    const params = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5), format: 'jsonv2', zoom: '18' });
    return (await this.lookup(`reverse?${params}`))[0] ?? null;
  }

  private async lookup(path: string): Promise<Place[]> {
    const base = process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org';
    if (base === 'off') throw new ServiceUnavailableException('Address search is disabled.');
    const cached = this.cache.get(path);
    if (cached) return cached;
    if (this.waiting >= 10) throw new ServiceUnavailableException('Address search is busy.');

    this.waiting++;
    const task = this.queue.then(async () => {
      const wait = this.lastRequest + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.lastRequest = Date.now();
      const response = await fetch(`${base}/${path}`, {
        headers: { 'User-Agent': 'GeoDurak/0.1 (https://github.com/umutships/GEODurak)', 'Accept-Language': 'tr' },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`Geocoder responded ${response.status}`);
      return response.json();
    });
    this.queue = task.catch(() => undefined);

    try {
      const body: any = await task;
      const places: Place[] = (Array.isArray(body) ? body : [body])
        .filter((item) => item?.display_name)
        .map((item) => ({
          address: String(item.display_name).slice(0, 255),
          latitude: Number(item.lat),
          longitude: Number(item.lon),
        }));
      if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(path, places);
      return places;
    } catch {
      throw new ServiceUnavailableException('Address search is unavailable.');
    } finally {
      this.waiting--;
    }
  }
}
