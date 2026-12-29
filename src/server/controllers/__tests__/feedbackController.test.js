// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/feedbackService.js');

import * as feedbackService from '../../services/feedbackService.js';
import { createFeedback, getFeedbacks } from '../feedbackController.js';
import { NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/feedback', getFeedbacks);
  server.post('/feedback', createFeedback);
  return server;
}

describe('feedbackController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates feedback and returns the plain-text confirmation', async () => {
    vi.mocked(feedbackService.createFeedback).mockResolvedValue(undefined);

    const res = await request(app()).post('/feedback')
      .send({ sessionId: 5, rating: 5, feedback: 'Great', user_id: 'KU001' });

    expect(res.status).toBe(200);
    expect(res.text).toBe('Thank you for your feedback!');
    expect(feedbackService.createFeedback).toHaveBeenCalledWith({
      sessionId: 5,
      rating: 5,
      feedback: 'Great',
      userKuId: 'KU001',
    });
  });

  it.each([
    [NotFoundError, 'Session not found', 404],
    [NotFoundError, 'User not found', 404],
    [ValidationError, 'Feedback already submitted for this session by this user', 400],
  ])('maps %s to plain-text %i', async (ErrorType, message, status) => {
    vi.mocked(feedbackService.createFeedback).mockRejectedValueOnce(new ErrorType(message));

    const res = await request(app()).post('/feedback').send({ sessionId: 5 });

    expect(res.status).toBe(status);
    expect(res.text).toBe(message);
  });

  it('returns feedbacks from the service', async () => {
    vi.mocked(feedbackService.listFeedbacks).mockResolvedValue([{ feedback_id: 1 }]);

    const res = await request(app()).get('/feedback?date_from=2026-01-01&date_to=2026-01-31');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ feedbacks: [{ feedback_id: 1 }] });
    expect(feedbackService.listFeedbacks).toHaveBeenCalledWith({
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    });
  });

  it('maps invalid date range to 400 JSON and unexpected errors to plain-text 500', async () => {
    vi.mocked(feedbackService.listFeedbacks)
      .mockRejectedValueOnce(new ValidationError('Invalid date range'))
      .mockRejectedValueOnce(new Error('boom'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    let res = await request(app()).get('/feedback');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid date range' });

    res = await request(app()).get('/feedback');
    expect(res.status).toBe(500);
    expect(res.text).toBe('Internal Server Error');
    err.mockRestore();
  });
});
