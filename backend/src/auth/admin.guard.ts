import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { UserRole } from './user.entity';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    return request.user?.role === UserRole.ADMIN;
  }
}
