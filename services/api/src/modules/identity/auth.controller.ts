import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  AuthResponse,
  CurrentUser,
  OtpChallengeResponse,
  TokenPair,
} from '@sarfaesi/shared-types';
import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  verifyOtpSchema,
  type LoginInput,
  type RegisterInput,
  type VerifyOtpInput,
} from '@sarfaesi/validation';
import type { AppRequest, AuthContext } from '../../common/auth-context.js';
import { Auth, Public } from '../../common/decorators.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { AuthService, type ClientMeta } from './auth.service.js';

const CHANNELS = new Set(['web', 'android', 'ios']);

function clientMeta(req: AppRequest, deviceName?: string): ClientMeta {
  const platform = req.header('x-client-platform');
  return {
    requestId: req.requestId,
    ip: req.ip ?? null,
    userAgent: req.header('user-agent') ?? null,
    deviceName,
    channel: platform && CHANNELS.has(platform) ? (platform as ClientMeta['channel']) : 'web',
  };
}

/** SO-ARCH-001 §10.2 authentication endpoints. OTP-first; passwords and MFA come later. */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Req() req: AppRequest,
  ): Promise<OtpChallengeResponse> {
    return this.auth.register(body, clientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.ACCEPTED)
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: AppRequest,
  ): Promise<OtpChallengeResponse> {
    return this.auth.login(body, clientMeta(req));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  verifyOtp(
    @Body(new ZodValidationPipe(verifyOtpSchema)) body: VerifyOtpInput,
    @Req() req: AppRequest,
  ): Promise<AuthResponse> {
    return this.auth.verifyOtp(body, clientMeta(req, body.deviceName));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken: string },
    @Req() req: AppRequest,
  ): Promise<TokenPair> {
    return this.auth.refresh(body.refreshToken, clientMeta(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(
    @Body(new ZodValidationPipe(logoutSchema)) body: { refreshToken: string },
    @Req() req: AppRequest,
  ): Promise<void> {
    return this.auth.logout(body.refreshToken, clientMeta(req));
  }

  @ApiBearerAuth()
  @Get('me')
  me(@Auth() auth: AuthContext): Promise<CurrentUser> {
    return this.auth.me(auth.userId!);
  }
}
