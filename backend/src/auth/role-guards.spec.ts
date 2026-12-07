import { AdminGuard } from './admin.guard';
import { PassengerGuard } from './passenger.guard';
import { UserRole } from './user.entity';

describe('AdminGuard and PassengerGuard', () => {
  const contextFor = (role: UserRole) => ({
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  }) as never;

  it('preserves admin-only access and rejects drivers and passengers', () => {
    const guard = new AdminGuard();
    expect(guard.canActivate(contextFor(UserRole.ADMIN))).toBe(true);
    expect(guard.canActivate(contextFor(UserRole.DRIVER))).toBe(false);
    expect(guard.canActivate(contextFor(UserRole.PASSENGER))).toBe(false);
  });

  it('provides a reusable passenger-only guard', () => {
    const guard = new PassengerGuard();
    expect(guard.canActivate(contextFor(UserRole.PASSENGER))).toBe(true);
    expect(guard.canActivate(contextFor(UserRole.ADMIN))).toBe(false);
    expect(guard.canActivate(contextFor(UserRole.DRIVER))).toBe(false);
  });
});
