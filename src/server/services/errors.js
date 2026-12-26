export class ServiceError extends Error {
  constructor(message, code) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
  }
}

export class ValidationError extends ServiceError {
  constructor(message) {
    super(message, 'VALIDATION_ERROR');
  }
}

export class NotFoundError extends ServiceError {
  constructor(message) {
    super(message, 'NOT_FOUND');
  }
}

export class ConflictError extends ServiceError {
  constructor(message) {
    super(message, 'CONFLICT');
  }
}

export class ForbiddenError extends ServiceError {
  constructor(message) {
    super(message, 'FORBIDDEN');
  }
}
