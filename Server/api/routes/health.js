import { Router } from 'express';

export function createHealthRouter({ pool, redisClient }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const checks = { db: 'down', redis: 'down' };
    try {
      await pool.query('SELECT 1');
      checks.db = 'ok';
    } catch {
      checks.db = 'down';
    }

    try {
      if (redisClient?.isOpen) {
        const pong = await redisClient.ping();
        checks.redis = pong === 'PONG' ? 'ok' : 'degraded';
      } else {
        checks.redis = 'disconnected';
      }
    } catch {
      checks.redis = 'down';
    }

    const healthy = checks.db === 'ok';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'api',
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
