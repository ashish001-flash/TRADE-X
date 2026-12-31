import pg from 'pg';

const { Pool } = pg;

export const RETRYABLE_PG_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
]);

export class OptimisticLockError extends Error {
  constructor(message = 'Optimistic concurrency version conflict') {
    super(message);
    this.name = 'OptimisticLockError';
    this.code = 'VERSION_CONFLICT';
  }
}

let pool = null;

export function createPool(databaseUrl) {
  return new Pool({
    connectionString: databaseUrl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export function getPool(databaseUrl) {
  if (!pool) {
    const url = databaseUrl || process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not configured');
    }
    pool = createPool(url);
  }
  return pool;
}

export async function query(text, params = [], db = null) {
  const target = db || getPool();
  return target.query(text, params);
}

/**
 * Execute `fn(client)` inside a single PostgreSQL transaction.
 */
export async function withTransaction(fn, existingPool = null) {
  const targetPool = existingPool || getPool();
  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors on broken connections
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Retry a transactional operation on optimistic lock conflict or retryable PG errors.
 */
export async function withRetryOnConflict(fn, { maxAttempts = 5, baseDelayMs = 15 } = {}) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await fn(attempt);
    } catch (err) {
      const retryable =
        err instanceof OptimisticLockError ||
        RETRYABLE_PG_CODES.has(err?.code);
      if (!retryable || attempt >= maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * baseDelayMs);
      const delay = baseDelayMs * 2 ** (attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
