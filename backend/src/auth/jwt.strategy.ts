import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      issuer: `geodurak:${config.getOrThrow<string>('DB_NAME')}`,
    });
  }

  async validate(payload: any) {
    if (payload.tokenUse !== 'access') throw new UnauthorizedException();
    return { userId: payload.sub, phone: payload.phone, role: payload.role };
  }
}
