import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';
import { UserRole } from './user.entity';

describe('JwtStrategy database role validation', () => {
  it('rejects role-changed tokens and missing or disabled users', async () => {
    const findOne = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'user-1',
        phone: '+905551234567',
        role: UserRole.ADMIN,
        tokenVersion: 1,
        isActive: true,
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'user-3',
        phone: '+905551234569',
        role: UserRole.PASSENGER,
        tokenVersion: 1,
        isActive: false,
      });
    const strategy = Object.create(JwtStrategy.prototype) as JwtStrategy;
    (
      strategy as unknown as { usersRepository: { findOne: typeof findOne } }
    ).usersRepository = { findOne };

    await expect(
      strategy.validate({
        sub: 'user-1',
        phone: '+905551234567',
        role: UserRole.PASSENGER,
        tokenUse: 'access',
        tokenVersion: 1,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      strategy.validate({
        sub: 'missing',
        phone: '+905551234567',
        role: UserRole.PASSENGER,
        tokenUse: 'access',
        tokenVersion: 1,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      strategy.validate({
        sub: 'user-3',
        phone: '+905551234569',
        role: UserRole.PASSENGER,
        tokenUse: 'access',
        tokenVersion: 1,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('requires the current JWT issuer while validating a WebSocket token', async () => {
    const verifyAsync = jest.fn().mockResolvedValue({
      sub: 'user-1',
      phone: '+905551234567',
      role: UserRole.PASSENGER,
      tokenUse: 'access',
      tokenVersion: 1,
    });
    const strategy = Object.create(JwtStrategy.prototype);
    strategy.issuer = 'geodurak:test:jwt-v2';
    strategy.jwt = { verifyAsync };
    strategy.validate = jest
      .fn()
      .mockResolvedValue({ userId: 'user-1', role: UserRole.PASSENGER });

    await expect(strategy.validateSocketToken('token')).resolves.toMatchObject({
      sub: 'user-1',
      role: UserRole.PASSENGER,
    });
    expect(verifyAsync).toHaveBeenCalledWith('token', {
      issuer: 'geodurak:test:jwt-v2',
    });
  });
});
