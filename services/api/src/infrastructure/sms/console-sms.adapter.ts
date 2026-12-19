import { Logger } from '@nestjs/common';
import type { SmsPort } from './sms.port.js';

/** Development driver. Logs a masked number and never the code. */
export class ConsoleSmsAdapter implements SmsPort {
  private readonly logger = new Logger('ConsoleSms');

  async sendOtp(mobile: string, _code: string, ttlMinutes: number): Promise<void> {
    this.logger.log(
      `OTP sent to ${mobile.slice(0, 3)}XXXXXX${mobile.slice(-4)} (valid ${ttlMinutes} min)`,
    );
  }
}
