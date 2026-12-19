import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';

const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface EncryptedField {
  ciphertext: Buffer;
  keyId: string;
}

/**
 * Application-level AES-256-GCM for sensitive borrower fields (loan account
 * numbers, property addresses). Layout: iv(12) | tag(16) | ciphertext.
 * The key id is stored beside the ciphertext so keys can rotate; in AWS the
 * key ring is loaded from Secrets Manager / KMS data keys.
 */
@Injectable()
export class FieldEncryptionService {
  private readonly keys: Map<string, Buffer>;
  private readonly activeKeyId: string;

  constructor(
    @Inject(ENV) env: Pick<Env, 'FIELD_ENCRYPTION_KEYS' | 'FIELD_ENCRYPTION_ACTIVE_KEY_ID'>,
  ) {
    this.keys = env.FIELD_ENCRYPTION_KEYS;
    this.activeKeyId = env.FIELD_ENCRYPTION_ACTIVE_KEY_ID;
  }

  encrypt(plaintext: string, aad?: string): EncryptedField {
    const key = this.keys.get(this.activeKeyId)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    if (aad) cipher.setAAD(Buffer.from(aad));
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return { ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]), keyId: this.activeKeyId };
  }

  decrypt(field: EncryptedField, aad?: string): string {
    const key = this.keys.get(field.keyId);
    if (!key) throw new Error(`Unknown encryption key id ${field.keyId}`);
    const iv = field.ciphertext.subarray(0, IV_BYTES);
    const tag = field.ciphertext.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const body = field.ciphertext.subarray(IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    if (aad) decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  }
}
