import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/**
 * Object storage for retrieved source files (ARCH §9). Binaries never go into
 * PostgreSQL; source_records keeps the key and checksum. Keys are content
 * addressed, so the same file fetched twice is stored once.
 */
export interface DocumentStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
}

export const DOCUMENT_STORE = Symbol('DOCUMENT_STORE');

export function sha256(body: Buffer | string): string {
  return createHash('sha256').update(body).digest('hex');
}

const EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/json': 'json',
  'text/html': 'html',
  'text/plain': 'txt',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** sources/<connector>/<aa>/<sha256>.<ext> */
export function sourceKey(connectorId: string, checksum: string, contentType: string): string {
  const ext = EXT[contentType.split(';')[0]!.trim()] ?? 'bin';
  return `sources/${connectorId.replace(/[^a-z0-9/-]/gi, '_')}/${checksum.slice(0, 2)}/${checksum}.${ext}`;
}

/** Development and tests. Never used in staging or production (see env validation). */
export class LocalDocumentStore implements DocumentStore {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error(`Invalid key ${key}`);
    return full;
  }

  async put(key: string, body: Buffer): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }
}

/** Source documents bucket: private, SSE-KMS, versioned (bucket policy lives in Terraform). */
export class S3DocumentStore implements DocumentStore {
  constructor(
    private readonly bucket: string,
    private readonly client: S3Client,
    private readonly kmsKeyId?: string,
  ) {}

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ChecksumAlgorithm: 'SHA256',
        ServerSideEncryption: 'aws:kms',
        ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (err) {
      if ((err as { name?: string }).name === 'NotFound') return false;
      throw err;
    }
  }
}
