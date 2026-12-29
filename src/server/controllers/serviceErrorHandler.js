import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../services/errors.js';

const statusByError = new Map([
  [ValidationError, 400],
  [NotFoundError, 404],
  [ConflictError, 409],
  [ForbiddenError, 403],
]);

export function sendServiceError(res, error, { messageKey = 'error', fallbackMessage = 'Internal server error' } = {}) {
  for (const [ErrorType, status] of statusByError) {
    if (error instanceof ErrorType) {
      return res.status(status).json({ [messageKey]: error.message });
    }
  }

  console.error(error);
  return res.status(500).json({ [messageKey]: fallbackMessage });
}
