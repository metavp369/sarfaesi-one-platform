/** Outbound SMS (OTP, alerts). DLT-registered templates are required in India. */
export interface SmsPort {
  sendOtp(mobile: string, code: string, ttlMinutes: number): Promise<void>;
}

export const SMS = Symbol('SMS');
