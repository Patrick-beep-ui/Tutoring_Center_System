// @vitest-environment node
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import sharp from 'sharp';
import { S3Client } from '@aws-sdk/client-s3';
import { createProfileStorage } from '../clients/profileStorage.js';
import { receiveProfileImage } from '../middlewares/uploadMiddleware.js';
import { createProfileImageController } from '../controllers/profileImageController.js';
import { createProfileImageService } from '../services/profileImageService.js';

const actor = { role: 'student', user_id: 2 };
const objects = new Map();
let server, url;
beforeEach(async () => {
  objects.clear();
  const service = createProfileImageService({
    findUser: async id => ({ user_id: Number(id), role: 'student', ku_id: '00012345' }),
    storage: () => ({
      get: key => objects.get(key),
      put: (key, body) => objects.set(key, body),
    }),
  });
  const controller = createProfileImageController(service);
  const app = express();
  app.use((req, res, next) => { req.user = actor; next(); });
  app.post('/:user_id', receiveProfileImage, controller.save);
  app.get('/:user_id', controller.read);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  url = 'http://127.0.0.1:' + server.address().port;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise(resolve => server.close(resolve));
});

function upload(bytes, userId = 2) {
  const body = new FormData();
  body.append('profilePic', new Blob([bytes], { type: 'image/png' }), 'test.png');
  return fetch(url + '/' + userId, { method: 'POST', body });
}

it('stores, reads and replaces a 400px WebP under the same user key', async () => {
  expect((await fetch(url + '/2')).status).toBe(404);
  for (const background of ['red', 'blue']) {
    const bytes = await sharp({ create: { width: 20, height: 20, channels: 3, background } }).png().toBuffer();
    expect((await upload(bytes)).status).toBe(200);
    const response = await fetch(url + '/2');
    expect(response.headers.get('content-type')).toMatch(/image\/webp/);
    const image = sharp(Buffer.from(await response.arrayBuffer()));
    expect(await image.metadata()).toMatchObject({ width: 400, height: 400, format: 'webp' });
    const pixel = await image.resize(1, 1).raw().toBuffer();
    expect(pixel[background === 'red' ? 0 : 2]).toBeGreaterThan(230);
  }
  expect([...objects.keys()]).toEqual(['profile/student/00012345.webp']);
});

it('blocks reads and updates of another student by a student', async () => {
  expect((await fetch(url + '/3')).status).toBe(403);
  expect((await upload('invalid', 3)).status).toBe(403);
  expect(objects.size).toBe(0);
});

it('rejects invalid content and large uploads before storage', async () => {
  expect((await upload('not a PNG')).status).toBe(400);
  expect((await upload(Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  expect(objects.size).toBe(0);
});

it('uses the private bucket and distinguishes missing objects from access errors', async () => {
  const send = vi.spyOn(S3Client.prototype, 'send').mockResolvedValueOnce({})
    .mockRejectedValueOnce(Object.assign(new Error(), { name: 'NoSuchKey' }))
    .mockRejectedValueOnce(new Error('AccessDenied'));
  const client = createProfileStorage({
    AWS_S3_BUCKET_NAME: 'test', AWS_DEFAULT_REGION: 'auto', AWS_ENDPOINT_URL: 'https://example.invalid',
    AWS_ACCESS_KEY_ID: 'fake', AWS_SECRET_ACCESS_KEY: 'fake',
  });
  await client.put('profile/student/00012345.webp', Buffer.from('test'));
  expect(send.mock.calls[0][0].input).toMatchObject({
    Bucket: 'test', Key: 'profile/student/00012345.webp', ContentType: 'image/webp',
  });
  expect(await client.get('profile/student/00012345.webp')).toBeNull();
  await expect(client.get('profile/student/00012345.webp')).rejects.toThrow('AccessDenied');
  expect(() => createProfileStorage({ NODE_ENV: 'production' })).toThrow();
});

it('reads tutor portraits by the stored KU ID, independently of the viewer role', async () => {
  const get = vi.fn().mockResolvedValue(Buffer.from('photo'));
  const service = createProfileImageService({
    findUser: async () => ({ role: 'tutor', ku_id: '00752' }),
    storage: () => ({ get }),
  });
  await service.read(actor, 99);
  expect(get).toHaveBeenCalledWith('profile/tutor/00752.webp');
});

it('never constructs a key from a missing or malformed identity', async () => {
  const storage = vi.fn();
  for (const ku_id of [null, '', '../other', 'folder/name']) {
    const service = createProfileImageService({
      findUser: async () => ({ role: 'student', ku_id }), storage,
    });
    expect(await service.read(actor, 2)).toEqual({ error: 'identity' });
  }
  expect(storage).not.toHaveBeenCalled();
});
