import { Global, Module } from '@nestjs/common';
import { ConsoleSmsAdapter } from './console-sms.adapter.js';
import { SMS } from './sms.port.js';

@Global()
@Module({ providers: [{ provide: SMS, useClass: ConsoleSmsAdapter }], exports: [SMS] })
export class SmsModule {}
