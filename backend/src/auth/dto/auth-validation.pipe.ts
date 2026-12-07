import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import {
  DriverRegistrationDto,
  LoginDto,
  PassengerRegistrationDto,
  RefreshTokenDto,
} from './auth.dto';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireOnlyKeys(body: Record<string, unknown>, keys: string[]) {
  const unknownKeys = Object.keys(body).filter(key => !keys.includes(key));
  if (unknownKeys.length) throw new BadRequestException(`Unexpected fields: ${unknownKeys.join(', ')}`);
}

function requireString(body: Record<string, unknown>, field: string, min: number, max: number) {
  const value = body[field];
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
    throw new BadRequestException(`${field} is invalid.`);
  }
  return value;
}

@Injectable()
export class LoginDtoPipe implements PipeTransform<unknown, LoginDto> {
  transform(value: unknown, _metadata: ArgumentMetadata): LoginDto {
    if (!isRecord(value)) throw new BadRequestException('A JSON object is required.');
    requireOnlyKeys(value, ['phone', 'password']);
    const phone = requireString(value, 'phone', 8, 16);
    if (!PHONE_PATTERN.test(phone)) throw new BadRequestException('phone is invalid.');
    return Object.assign(new LoginDto(), {
      phone,
      password: requireString(value, 'password', 1, 128),
    });
  }
}

@Injectable()
export class RefreshTokenDtoPipe implements PipeTransform<unknown, RefreshTokenDto> {
  transform(value: unknown, _metadata: ArgumentMetadata): RefreshTokenDto {
    if (!isRecord(value)) throw new BadRequestException('A JSON object is required.');
    requireOnlyKeys(value, ['refreshToken']);
    return Object.assign(new RefreshTokenDto(), {
      refreshToken: requireString(value, 'refreshToken', 1, 8192),
    });
  }
}

@Injectable()
export class DriverRegistrationDtoPipe implements PipeTransform<unknown, DriverRegistrationDto> {
  transform(value: unknown, _metadata: ArgumentMetadata): DriverRegistrationDto {
    if (!isRecord(value)) throw new BadRequestException('A JSON object is required.');
    requireOnlyKeys(value, ['phone', 'password', 'name', 'licensePlate', 'stationId']);
    const phone = requireString(value, 'phone', 8, 16);
    if (!PHONE_PATTERN.test(phone)) throw new BadRequestException('phone is invalid.');
    const stationId = requireString(value, 'stationId', 1, 36);
    if (!UUID_PATTERN.test(stationId)) throw new BadRequestException('stationId must be a UUID.');
    return Object.assign(new DriverRegistrationDto(), {
      phone,
      password: requireString(value, 'password', 10, 128),
      name: requireString(value, 'name', 1, 255).trim(),
      licensePlate: requireString(value, 'licensePlate', 1, 50).trim(),
      stationId,
    });
  }
}

@Injectable()
export class PassengerRegistrationDtoPipe implements PipeTransform<unknown, PassengerRegistrationDto> {
  transform(value: unknown, _metadata: ArgumentMetadata): PassengerRegistrationDto {
    if (!isRecord(value)) throw new BadRequestException('A JSON object is required.');
    requireOnlyKeys(value, ['phone', 'password', 'name']);
    const phone = requireString(value, 'phone', 8, 16);
    if (!PHONE_PATTERN.test(phone)) throw new BadRequestException('phone is invalid.');
    return Object.assign(new PassengerRegistrationDto(), {
      phone,
      password: requireString(value, 'password', 10, 128),
      name: requireString(value, 'name', 1, 255).trim(),
    });
  }
}
