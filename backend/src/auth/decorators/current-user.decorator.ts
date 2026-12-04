import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { JwtStrategy } from '../strategies/jwt.strategy';

export type CurrentUserData = Awaited<ReturnType<JwtStrategy['validate']>>;

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user: CurrentUserData }>();
    return request.user;
  },
);
