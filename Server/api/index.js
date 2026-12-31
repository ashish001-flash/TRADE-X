import { getConfig } from '../shared/config.js';
import { closePool, getPool } from '../shared/db.js';
import { createLogger } from '../shared/logger.js';
import { createRedisClient } from '../shared/redis.js';
import { createApp } from './app.js';

const logger = createLogger('api');

async function start() {
  const config = getConfig();
  const pool = getPool(config.DATABASE_URL);

  let redisClient = null;
  try {
    redisClient = await createRedisClient(config.REDIS_URL, logger);
  } catch (err) {
    logger.warn('Starting API without Redis connection (Postgres remains source of truth)', { err });
  }

  const app = createApp({ pool, redisClient, config, logger });
  const server = app.listen(config.API_PORT, () => {
    logger.info('TradeX API listening', { port: config.API_PORT, env: config.NODE_ENV });
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down API', { signal });
    server.close(async () => {
      try {
        if (redisClient?.isOpen) await redisClient.quit();
      } catch {
        // ignore
      }
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error('Fatal API startup error', { err });
  process.exit(1);
});
