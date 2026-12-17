const STATUS_BY_CODE = {
  invalid_request: 400,
  forbidden: 403,
  not_found: 404,
  needs_clarification: 422
};

class AppError extends Error {
  /**
   * Domain error mapped strictly to the four allowed API error codes.
   * @param {'forbidden'|'not_found'|'invalid_request'|'needs_clarification'} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'AppError';
    this.code = Object.hasOwn(STATUS_BY_CODE, code) ? code : 'invalid_request';
    this.statusCode = STATUS_BY_CODE[this.code];
  }
}

function forbidden(message = 'Access denied.') {
  return new AppError('forbidden', message);
}

function notFound(message = 'Requested resource was not found.') {
  return new AppError('not_found', message);
}

function invalidRequest(message = 'Invalid request.') {
  return new AppError('invalid_request', message);
}

function needsClarification(message = 'More specific information is needed to complete this request.') {
  return new AppError('needs_clarification', message);
}

module.exports = {
  AppError,
  STATUS_BY_CODE,
  forbidden,
  notFound,
  invalidRequest,
  needsClarification
};
