import { createClient } from 'redis';

export async function createRedisClient(redisUrl, logger) {
  const client = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy: (retries) => {
        const delay = Math.min(200 * 2 ** retries, 5000);
        return delay + Math.floor(Math.random() * 100);
      },
    },
  });

  client.on('error', (err) => {
    if (logger) {
      logger.error('Redis client error', { err });
    }
  });

  await client.connect();
  return client;
}

export async function safePublish(publisher, channel, payload, logger) {
  if (!publisher || !publisher.isOpen) {
    return false;
  }
  try {
    await publisher.publish(channel, JSON.stringify(payload));
    return true;
  } catch (err) {
    if (logger) {
      logger.warn('Redis publish failed (Postgres remains source of truth)', {
        channel,
        err,
      });
    }
    return false;
  }
}
