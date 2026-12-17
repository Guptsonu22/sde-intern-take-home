const { AppError } = require('../utils/errors');
const { sendError } = require('../utils/responseUtils');

function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.code, err.message, err.statusCode);
  }

  // Handle malformed JSON bodies rejected by express.json()
  if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))) {
    return sendError(res, 'invalid_request', 'Malformed JSON in request body.', 400);
  }

  if (err && err.type === 'entity.too.large') {
    return sendError(res, 'invalid_request', 'Request payload is too large.', 400);
  }

  return sendError(res, 'invalid_request', 'Unable to process request.', 500);
}

module.exports = { errorHandler };
