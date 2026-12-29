import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';

// Storage contract: put(key, webpBytes), get(key) -> bytes or null.
export function createProfileStorage(env = process.env) {
  const bucket = env.AWS_S3_BUCKET_NAME || env.AWS_BUCKET_NAME || env.AWS_BUCKET || env.BUCKET;
  const endpoint = env.AWS_ENDPOINT_URL || env.AWS_ENDPOINT_URL_S3 || env.AWS_S3_ENDPOINT || env.ENDPOINT;
  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION || env.REGION;
  const accessKeyId = env.AWS_ACCESS_KEY_ID || env.ACCESS_KEY_ID;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY || env.SECRET_ACCESS_KEY;

  if (!bucket && !endpoint && env.NODE_ENV !== 'production') {
    const root = join(homedir(), '.tutoring-center', 'images');
    return {
      async put(key, bytes) {
        await mkdir(dirname(join(root, key)), { recursive: true });
        await writeFile(join(root, key), bytes);
      },
      async get(key) {
        try {
          return await readFile(join(root, key));
        } catch (error) {
          if (error.code === 'ENOENT') return null;
          throw error;
        }
      },
    };
  }

  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) {
    throw new Error('Incomplete profile storage configuration');
  }
  const client = new S3Client({
    endpoint, region, credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  return {
    async put(key, bytes) {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: 'image/webp',
      }));
    },
    async get(key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return Buffer.from(await result.Body.transformToByteArray());
      } catch (error) {
        if (error.name === 'NoSuchKey') return null;
        throw error;
      }
    },
  };
}
