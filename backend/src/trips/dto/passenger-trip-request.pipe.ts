import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { PassengerTripRequestDto } from './passenger-trip-request.dto';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class PassengerTripRequestPipe implements PipeTransform<unknown, PassengerTripRequestDto> {
  transform(value: unknown, _metadata: ArgumentMetadata): PassengerTripRequestDto {
    if (!isRecord(value)) throw new BadRequestException('A JSON object is required.');
    const fields = [
      'pickupLatitude', 'pickupLongitude', 'destinationLatitude',
      'destinationLongitude', 'pickupAddress', 'destinationAddress',
    ];
    const unexpected = Object.keys(value).filter(key => !fields.includes(key));
    if (unexpected.length) throw new BadRequestException(`Unexpected fields: ${unexpected.join(', ')}`);
    const coordinate = (key: string, min: number, max: number) => {
      const v = value[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
        throw new BadRequestException(`${key} must be between ${min} and ${max}.`);
      }
      return v;
    };
    const label = (key: string) => {
      const v = value[key];
      if (typeof v !== 'string' || !v.trim() || v.length > 255) {
        throw new BadRequestException(`${key} must be between 1 and 255 characters.`);
      }
      return v.trim();
    };
    return Object.assign(new PassengerTripRequestDto(), {
      pickupLatitude: coordinate('pickupLatitude', -90, 90),
      pickupLongitude: coordinate('pickupLongitude', -180, 180),
      destinationLatitude: coordinate('destinationLatitude', -90, 90),
      destinationLongitude: coordinate('destinationLongitude', -180, 180),
      pickupAddress: label('pickupAddress'),
      destinationAddress: label('destinationAddress'),
    });
  }
}
