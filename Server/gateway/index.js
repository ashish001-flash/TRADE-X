import { getConfig } from '../shared/config.js';
import { createLogger } from '../shared/logger.js';
import { createRedisClient } from '../shared/redis.js';
import { createGatewayServer } from './server.js';

const logger = createLogger('gateway');

async function start() {
  const config = getConfig();
  const subscriber = await createRedisClient(config.REDIS_URL, logger);

  const gateway = createGatewayServer({ config, subscriber, logger });
  gateway.server.listen(config.GATEWAY_PORT, () => {
    logger.info('WebSocket gateway listening', { port: config.GATEWAY_PORT });
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down gateway', { signal });
    await gateway.close();
    try {
      if (subscriber.isOpen) await subscriber.quit();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error('Fatal gateway startup error', { err });
  process.exit(1);
});
