// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mocks = vi.hoisted(() => ({ editSession: vi.fn() }));

vi.mock('../../services/sessionService.js', () => ({ editSession: mocks.editSession }));

import { editSession } from '../sessionsController.js';

function app() {
  const server = express();
  server.use(express.json());
  server.put('/api/sessions/session/:session_id', editSession);
  return server;
}

describe('sessionsController editSession', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editSession.mockResolvedValue(undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('passes APPLICATION_URL to the service when configured', async () => {
    vi.stubEnv('APPLICATION_URL', 'https://tutors.example.test');
    const payload = { session_time: '10:00', source: 'scheduled' };

    const res = await request(app()).put('/api/sessions/session/8').send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Session updated successfully' });
    expect(mocks.editSession).toHaveBeenCalledWith({
      sessionId: '8',
      data: payload,
      applicationUrl: 'https://tutors.example.test',
    });
  });

  it('falls back to the request origin when APPLICATION_URL is unset', async () => {
    vi.stubEnv('APPLICATION_URL', '');
    const payload = { session_time: '10:00' };

    const res = await request(app())
      .put('/api/sessions/session/8')
      .set('Host', 'internal-host.example.test:8080')
      .send(payload);

    expect(res.status).toBe(200);
    expect(mocks.editSession).toHaveBeenCalledWith({
      sessionId: '8',
      data: payload,
      applicationUrl: 'http://internal-host.example.test:8080',
    });
  });
});
