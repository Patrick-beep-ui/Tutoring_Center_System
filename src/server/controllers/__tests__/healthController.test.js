// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mocks = vi.hoisted(() => ({ authenticate: vi.fn() }));

vi.mock('../../connection.js', () => ({ default: { authenticate: mocks.authenticate } }));

import { getHealth } from '../healthController.js';

function app() {
  const server = express();
  server.get('/api/health', getHealth);
  return server;
}

describe('healthController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 200 healthy when the database responds', async () => {
    mocks.authenticate.mockResolvedValue(undefined);

    const res = await request(app()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'healthy',
      database: 'connected',
      uptime: expect.any(Number),
    });
    expect(mocks.authenticate).toHaveBeenCalledOnce();
  });

  it('returns 503 unhealthy when the database fails', async () => {
    mocks.authenticate.mockRejectedValue(new Error('connection refused'));

    const res = await request(app()).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'unhealthy',
      database: 'disconnected',
    });
  });
});
