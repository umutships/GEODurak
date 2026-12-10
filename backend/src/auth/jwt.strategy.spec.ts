import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';
import { UserRole } from './user.entity';

describe('JwtStrategy database role validation', () => {
  it('uses the persisted role and rejects missing or mismatched users', async () => {
    const findOne = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'user-1',
        phone: '+905551234567',
        role: UserRole.PASSENGER,
      })
      .mockResolvedValueOnce(null);
    const strategy = Object.create(JwtStrategy.prototype) as JwtStrategy;
    (strategy as unknown as { usersRepository: { findOne: typeof findOne } }).usersRepository = { findOne };

    await expect(strategy.validate({
      sub: 'user-1',
      phone: '+905551234567',
      role: UserRole.ADMIN,
      tokenUse: 'access',
    })).resolves.toEqual({
      userId: 'user-1',
      phone: '+905551234567',
      role: UserRole.PASSENGER,
    });

    await expect(strategy.validate({
      sub: 'missing',
      phone: '+905551234567',
      role: UserRole.PASSENGER,
      tokenUse: 'access',
    })).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
