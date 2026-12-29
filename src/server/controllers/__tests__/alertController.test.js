// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/alertService.js');

import * as alertService from '../../services/alertService.js';
import { getAlerts, evaluateAlerts, markAlertRead } from '../alertController.js';
import { NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/alerts', getAlerts);
  server.get('/alerts/evaluate', evaluateAlerts);
  server.put('/alerts/:id/read', markAlertRead);
  return server;
}

describe('alertController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns alerts from service with query args', async () => {
    vi.mocked(alertService.listAlerts).mockResolvedValue({ alerts: [{ alert_id: 1 }], window: 'recent' });
    const res = await request(app()).get('/alerts?semester_id=7&status=unread&limit=5&date_from=2026-01-01&date_to=2026-01-31');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ alerts: [{ alert_id: 1 }], window: 'recent' });
    expect(alertService.listAlerts).toHaveBeenCalledWith({
      semesterId: '7',
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      status: 'unread',
      limit: '5',
    });
  });

  it('maps service validation/not-found errors', async () => {
    vi.mocked(alertService.listAlerts).mockRejectedValueOnce(new ValidationError('Invalid date range'));
    let res = await request(app()).get('/alerts');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid date range' });

    vi.mocked(alertService.listAlerts).mockRejectedValueOnce(new NotFoundError('No current semester is set'));
    res = await request(app()).get('/alerts');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No current semester is set' });
  });

  it('evaluates alerts and marks read', async () => {
    vi.mocked(alertService.evaluateAlerts).mockResolvedValue({ generated: [{ category: 'x', count: 1 }], semester_id: 7 });
    let res = await request(app()).get('/alerts/evaluate?semester_id=7');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ generated: [{ category: 'x', count: 1 }], semester_id: 7 });
    expect(alertService.evaluateAlerts).toHaveBeenCalledWith({ semesterId: '7' });

    vi.mocked(alertService.markAlertRead).mockResolvedValue({ message: 'Alert marked as read' });
    res = await request(app()).put('/alerts/9/read');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Alert marked as read' });
    expect(alertService.markAlertRead).toHaveBeenCalledWith({ alertId: '9' });
  });

  it('returns 500 for unexpected errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(alertService.markAlertRead).mockRejectedValue(new Error('boom'));
    const res = await request(app()).put('/alerts/1/read');
    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });
});
