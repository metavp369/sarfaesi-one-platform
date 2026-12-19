import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ANONYMOUS, type AppRequest } from '../../common/auth-context.js';
import { IS_PUBLIC } from '../../common/decorators.js';
import { TokenService } from './token.service.js';

/**
 * Global authentication. Every route requires a valid access token unless it
 * is marked @Public(). On public routes a bad or expired token is ignored, so
 * a stale token never hides public content.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    req.auth = ANONYMOUS;

    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (token) {
      try {
        const claims = await this.tokens.verifyAccessToken(token);
        req.auth = {
          userId: claims.sub,
          roles: claims.roles,
          organisationId: claims.org,
          sessionFamilyId: claims.sid,
        };
      } catch {
        if (!isPublic) throw new UnauthorizedException('Invalid or expired access token');
      }
    }
    if (!isPublic && !req.auth.userId) throw new UnauthorizedException('Sign in required');
    return true;
  }
}
