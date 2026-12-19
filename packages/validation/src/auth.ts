import {
  CONSENT_PURPOSES,
  LOCALES,
  SELF_SERVICE_ROLES,
  type LoginRequest,
  type LogoutRequest,
  type RefreshRequest,
  type RegisterRequest,
  type VerifyOtpRequest,
} from '@sarfaesi/shared-types';
import { z } from 'zod';
import { fullName, indianMobile, optionalEmail, otpCode, uuid } from './primitives.js';

export const registerSchema = z.object({
  fullName,
  mobile: indianMobile,
  email: optionalEmail,
  state: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  preferredLanguage: z.enum(LOCALES).default('en'),
  role: z.enum(SELF_SERVICE_ROLES),
  consents: z
    .array(z.enum(CONSENT_PURPOSES))
    .refine((c) => c.includes('account'), 'Consent to the privacy notice is required')
    .transform((c) => [...new Set(c)]),
  privacyNoticeVersion: z.string().trim().min(1).max(40),
}) satisfies z.ZodType<RegisterRequest, unknown>;

export const loginSchema = z.object({
  mobile: indianMobile,
}) satisfies z.ZodType<LoginRequest, unknown>;

export const verifyOtpSchema = z.object({
  challengeId: uuid,
  code: otpCode,
  deviceName: z.string().trim().max(120).optional(),
}) satisfies z.ZodType<VerifyOtpRequest, unknown>;

const refreshToken = z.string().min(32).max(512);

export const refreshSchema = z.object({ refreshToken }) satisfies z.ZodType<
  RefreshRequest,
  unknown
>;
export const logoutSchema = z.object({ refreshToken }) satisfies z.ZodType<LogoutRequest, unknown>;

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
