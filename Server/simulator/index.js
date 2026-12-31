import { getConfig } from '../shared/config.js';
import { closePool, getPool } from '../shared/db.js';
import { createLogger } from '../shared/logger.js';
import { createRedisClient } from '../shared/redis.js';
import { createSimulator } from './engine.js';

const logger = createLogger('simulator');

async function start() {
  const config = getConfig();
  const pool = getPool(config.DATABASE_URL);
  const redisClient = await createRedisClient(config.REDIS_URL, logger);

  const simulator = createSimulator({
    pool,
    redisClient,
    logger,
    intervalMs: config.SIMULATOR_TICK_INTERVAL_MS,
  });

  await simulator.start();

  const shutdown = async (signal) => {
    logger.info('Shutting down simulator', { signal });
    simulator.stop();
    try {
      if (redisClient.isOpen) await redisClient.quit();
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
  logger.error('Fatal simulator startup error', { err });
  process.exit(1);
});
