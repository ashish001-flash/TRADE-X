import { AUTH_COOKIE_NAME, verifyAuthToken } from '../../shared/auth.js';
import { AppError } from './errors.js';

export function createRequireAuth(jwtSecret) {
  return (req, _res, next) => {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    try {
      const payload = verifyAuthToken(token, jwtSecret);
      if (!payload?.sub) {
        return next(new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token'));
      }
      req.user = { id: payload.sub, email: payload.email };
      return next();
    } catch {
      return next(new AppError(401, 'INVALID_TOKEN', 'Session expired or invalid'));
    }
  };
}
