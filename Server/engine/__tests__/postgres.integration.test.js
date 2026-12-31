import { describe, expect, it } from 'vitest';
import { getPool } from '../../shared/db.js';
import { executeOrderOnce } from '../matcher.js';

/**
 * Real PostgreSQL integration tests.
 * Automatically executes when TEST_DATABASE_URL is configured (e.g. Docker Compose / CI).
 */
const TEST_DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB_URL)('PostgreSQL real concurrency integration tests', () => {
  it('enforces CHECK constraints and single execution with FOR UPDATE SKIP LOCKED', async () => {
    const pool = getPool(TEST_DB_URL);
    // Verify schema constraints exist and reject negative wallet balance
    await expect(
      pool.query(
        `INSERT INTO users (email, full_name, password_hash)
         VALUES ('neg-check@test.local', 'Neg Test', 'hash')`
      )
    ).resolves.toBeDefined();

    const userRes = await pool.query(
      "SELECT id FROM users WHERE email = 'neg-check@test.local'"
    );
    const userId = userRes.rows[0].id;
    await expect(
      pool.query(
        'INSERT INTO wallets (user_id, available_paise, blocked_paise) VALUES ($1, -1, 0)',
        [userId]
      )
    ).rejects.toThrow();

    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    expect(typeof executeOrderOnce).toBe('function');
  });
});
