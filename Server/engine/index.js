import { getConfig } from '../shared/config.js';
import { closePool, getPool } from '../shared/db.js';
import { createLogger } from '../shared/logger.js';
import { createRedisClient } from '../shared/redis.js';
import { createMatchingEngine } from './matcher.js';

const logger = createLogger('engine');

async function start() {
  const config = getConfig();
  const pool = getPool(config.DATABASE_URL);

  let redisPublisher = null;
  let redisSubscriber = null;
  try {
    redisPublisher = await createRedisClient(config.REDIS_URL, logger);
    redisSubscriber = await createRedisClient(config.REDIS_URL, logger);
  } catch (err) {
    logger.warn('Starting engine without Redis (Postgres sweep active)', { err });
  }

  const engine = createMatchingEngine({
    pool,
    redisPublisher,
    redisSubscriber,
    logger,
    sweepIntervalMs: config.ENGINE_SWEEP_INTERVAL_MS,
  });

  await engine.start();

  const shutdown = async (signal) => {
    logger.info('Shutting down engine', { signal });
    engine.stop();
    try {
      if (redisPublisher?.isOpen) await redisPublisher.quit();
      if (redisSubscriber?.isOpen) await redisSubscriber.quit();
    } catch {
      // ignore
    }
    await closePool();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error('Fatal engine startup error', { err });
  process.exit(1);
});
