import { z } from 'zod';

/**
 * Indian mobile number, normalised to E.164 (+91XXXXXXXXXX).
 * Accepts 10 digits starting 6-9, optionally prefixed by 0, 91 or +91, with
 * spaces or dashes.
 */
export const indianMobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(
    z
      .string()
      .regex(/^(?:\+91|91|0)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number')
      .transform((v) => `+91${v.slice(-10)}`),
  );

export const otpCode = z.string().regex(/^\d{6}$/, 'OTP must be 6 digits');

export const uuid = z.uuid();

export const fullName = z.string().trim().min(2).max(200);

export const optionalEmail = z
  .email()
  .max(255)
  .transform((v) => v.toLowerCase())
  .optional();

/** Indian currency amounts are carried as decimal strings to avoid float rounding. */
export const inrAmount = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(z.string().regex(/^\d{1,15}(\.\d{1,2})?$/, 'Amount must be a positive rupee value'));

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
