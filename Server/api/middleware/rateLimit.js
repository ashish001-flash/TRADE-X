import rateLimit from 'express-rate-limit';

export function createAuthRateLimiter({ windowMs = 15 * 60 * 1000, max = 30 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many authentication attempts. Please try again later.',
      },
    },
  });
}

export function createOrderRateLimiter({ windowMs = 60 * 1000, max = 60 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many order requests. Please slow down.',
      },
    },
  });
}
