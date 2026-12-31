export class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message || 'Invalid request body',
          parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        )
      );
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

export function validateQuery(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message || 'Invalid query parameters',
          parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        )
      );
    }
    req.validatedQuery = parsed.data;
    return next();
  };
}

export function validateUuidParam(paramName, schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.params[paramName]);
    if (!parsed.success) {
      return next(new AppError(400, 'INVALID_PARAM', `Invalid ${paramName} parameter`));
    }
    return next();
  };
}

export function createErrorHandler(logger) {
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }

    // PostgreSQL unique violation
    if (err?.code === '23505') {
      return res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'Resource already exists',
        },
      });
    }

    // Malformed JSON body
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body',
        },
      });
    }

    if (logger) {
      logger.error('Unhandled API error', {
        method: req.method,
        path: req.path,
        err,
      });
    }

    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred',
      },
    });
  };
}
