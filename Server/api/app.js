import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createRequireAuth } from './middleware/auth.js';
import { AppError, createErrorHandler } from './middleware/errors.js';
import { createAuthRateLimiter, createOrderRateLimiter } from './middleware/rateLimit.js';
import { createAuthRouter } from './routes/auth.js';
import { createHealthRouter } from './routes/health.js';
import { createOrdersRouter } from './routes/orders.js';
import { createPortfolioRouter } from './routes/portfolio.js';
import { createStocksRouter } from './routes/stocks.js';
import { createWalletRouter } from './routes/wallet.js';
import { createWatchlistsRouter } from './routes/watchlists.js';

export function createApp({ pool, redisClient = null, config, logger, rateLimits = {} }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser requests with no Origin header (e.g. curl/healthchecks)
        if (!origin || origin === config.CLIENT_URL) {
          return callback(null, true);
        }
        return callback(new AppError(403, 'CORS_FORBIDDEN', 'Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  const requireAuth = createRequireAuth(config.JWT_SECRET);
  const authLimiter = createAuthRateLimiter(rateLimits.auth);
  const orderLimiter = createOrderRateLimiter(rateLimits.orders);

  app.use('/api/health', createHealthRouter({ pool, redisClient }));
  app.use('/api/auth', createAuthRouter({ pool, config, requireAuth, authLimiter }));
  app.use('/api/wallet', createWalletRouter({ pool, requireAuth }));
  app.use('/api/stocks', createStocksRouter({ pool }));
  app.use('/api/watchlists', createWatchlistsRouter({ pool, requireAuth }));
  app.use(
    '/api/orders',
    createOrdersRouter({ pool, redisClient, logger, requireAuth, orderLimiter })
  );
  app.use('/api/portfolio', createPortfolioRouter({ pool, requireAuth }));

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Endpoint not found'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
