// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { sendServiceError } from '../../controllers/serviceErrorHandler.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
}

describe('sendServiceError', () => {
  it.each([
    [new ValidationError('Invalid input'), 400],
    [new NotFoundError('Missing item'), 404],
    [new ConflictError('Already exists'), 409],
  ])('maps %s to %i', (error, status) => {
    const res = response();

    sendServiceError(res, error);

    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ error: error.message });
  });
});
