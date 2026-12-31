import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AUTH_COOKIE_NAME } from '../../shared/auth.js';
import { createApp } from '../app.js';

/**
 * Lightweight transactional in-memory pool implementing the exact SQL queries
 * used by auth, wallet, and health routes (for CI/environments without Postgres).
 * Real PostgreSQL integration tests are added in Phase 7.
 */
function createInMemoryPool() {
  const state = {
    users: [],
    wallets: [],
    ledgerEntries: [],
    watchlists: [],
    txEvents: [],
    failOnLedgerInsert: false,
    dbDown: false,
  };

  function snapshot() {
    return {
      users: structuredClone(state.users),
      wallets: structuredClone(state.wallets),
      ledgerEntries: structuredClone(state.ledgerEntries),
      watchlists: structuredClone(state.watchlists),
    };
  }

  function restore(snap) {
    state.users = snap.users;
    state.wallets = snap.wallets;
    state.ledgerEntries = snap.ledgerEntries;
    state.watchlists = snap.watchlists;
  }

  async function runQuery(sql, params = []) {
    if (state.dbDown) {
      throw new Error('DB connection failed');
    }
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }] };
    }
    if (normalized.startsWith('SELECT id FROM users WHERE email = $1')) {
      const found = state.users.find((u) => u.email === params[0]);
      return { rows: found ? [{ id: found.id }] : [] };
    }
    if (normalized.startsWith('INSERT INTO users')) {
      const [email, fullName, passwordHash] = params;
      const user = {
        id: crypto.randomUUID(),
        email,
        full_name: fullName,
        password_hash: passwordHash,
        created_at: new Date().toISOString(),
      };
      state.users.push(user);
      return {
        rows: [
          {
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            created_at: user.created_at,
          },
        ],
      };
    }
    if (normalized.startsWith('INSERT INTO wallets')) {
      const [userId, availablePaise] = params;
      const wallet = {
        user_id: userId,
        available_paise: String(availablePaise),
        blocked_paise: '0',
        version: 1,
        updated_at: new Date().toISOString(),
      };
      state.wallets.push(wallet);
      return { rows: [wallet] };
    }
    if (normalized.startsWith('INSERT INTO ledger_entries')) {
      if (state.failOnLedgerInsert) {
        throw new Error('Simulated ledger failure');
      }
      const [userId, deltaAvail, description] = params;
      const entry = {
        id: crypto.randomUUID(),
        user_id: userId,
        order_id: null,
        entry_type: 'INITIAL_CREDIT',
        delta_available_paise: String(deltaAvail),
        delta_blocked_paise: '0',
        balance_after_available_paise: String(deltaAvail),
        balance_after_blocked_paise: '0',
        description,
        created_at: new Date().toISOString(),
      };
      state.ledgerEntries.push(entry);
      return { rows: [entry] };
    }
    if (normalized.startsWith('INSERT INTO watchlists')) {
      const [userId] = params;
      const wl = { id: crypto.randomUUID(), user_id: userId, name: 'Watchlist 1' };
      state.watchlists.push(wl);
      return { rows: [wl] };
    }
    if (normalized.includes('FROM users u JOIN wallets w ON w.user_id = u.id WHERE u.email = $1')) {
      const u = state.users.find((x) => x.email === params[0]);
      if (!u) return { rows: [] };
      const w = state.wallets.find((x) => x.user_id === u.id);
      return {
        rows: [
          {
            ...u,
            available_paise: w.available_paise,
            blocked_paise: w.blocked_paise,
            version: w.version,
            wallet_updated_at: w.updated_at,
          },
        ],
      };
    }
    if (normalized.includes('FROM users u JOIN wallets w ON w.user_id = u.id WHERE u.id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      if (!u) return { rows: [] };
      const w = state.wallets.find((x) => x.user_id === u.id);
      return {
        rows: [
          {
            id: u.id,
            email: u.email,
            full_name: u.full_name,
            created_at: u.created_at,
            available_paise: w.available_paise,
            blocked_paise: w.blocked_paise,
            version: w.version,
            wallet_updated_at: w.updated_at,
          },
        ],
      };
    }
    if (normalized.includes('FROM wallets WHERE user_id = $1')) {
      const w = state.wallets.find((x) => x.user_id === params[0]);
      return { rows: w ? [w] : [] };
    }
    if (normalized.includes('COUNT(*)::int AS total FROM ledger_entries WHERE user_id = $1')) {
      const count = state.ledgerEntries.filter((e) => e.user_id === params[0]).length;
      return { rows: [{ total: count }] };
    }
    if (normalized.includes('FROM ledger_entries WHERE user_id = $1')) {
      const [userId, limit, offset] = params;
      const rows = state.ledgerEntries
        .filter((e) => e.user_id === userId)
        .slice(offset, offset + limit);
      return { rows };
    }
    throw new Error(`Unhandled SQL in test pool: ${normalized}`);
  }

  return {
    state,
    query: runQuery,
    async connect() {
      let snap = null;
      return {
        async query(sql, params) {
          const cmd = sql.trim().toUpperCase();
          if (cmd === 'BEGIN') {
            snap = snapshot();
            state.txEvents.push('BEGIN');
            return { rows: [] };
          }
          if (cmd === 'COMMIT') {
            snap = null;
            state.txEvents.push('COMMIT');
            return { rows: [] };
          }
          if (cmd === 'ROLLBACK') {
            if (snap) restore(snap);
            snap = null;
            state.txEvents.push('ROLLBACK');
            return { rows: [] };
          }
          return runQuery(sql, params);
        },
        release() {},
      };
    },
  };
}

const TEST_CONFIG = {
  NODE_ENV: 'test',
  JWT_SECRET: 'super-long-test-jwt-secret-value-12345',
  CLIENT_URL: 'http://localhost:5173',
};

describe('Auth & Wallet API', () => {
  let pool;
  let app;

  beforeEach(() => {
    pool = createInMemoryPool();
    app = createApp({
      pool,
      redisClient: { isOpen: true, ping: async () => 'PONG' },
      config: TEST_CONFIG,
      logger: { info() {}, warn() {}, error() {}, debug() {} },
      rateLimits: { auth: { windowMs: 60_000, max: 100 } },
    });
  });

  it('registers user with ₹1,00,000 wallet, ledger row, and default watchlist in one transaction', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({
        fullName: 'Priya Nair',
        email: 'PRIYA@Example.com',
        password: 'password123',
      });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('priya@example.com');
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.wallet.availablePaise).toBe('10000000');
    expect(res.body.wallet.blockedPaise).toBe('0');
    expect(res.body.wallet.totalPaise).toBe('10000000');
    expect(res.body.wallet.version).toBe(1);

    const setCookie = res.headers['set-cookie']?.join(';') || '';
    expect(setCookie).toContain(`${AUTH_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');

    expect(pool.state.txEvents).toEqual(['BEGIN', 'COMMIT']);
    expect(pool.state.users).toHaveLength(1);
    expect(pool.state.wallets).toHaveLength(1);
    expect(pool.state.ledgerEntries).toHaveLength(1);
    expect(pool.state.ledgerEntries[0].entry_type).toBe('INITIAL_CREDIT');
    expect(pool.state.watchlists).toHaveLength(1);
  });

  it('rolls back user & wallet if ledger insertion fails during registration', async () => {
    pool.state.failOnLedgerInsert = true;
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        fullName: 'Rollback User',
        email: 'rollback@example.com',
        password: 'password123',
      });

    expect(res.status).toBe(500);
    expect(pool.state.txEvents).toEqual(['BEGIN', 'ROLLBACK']);
    expect(pool.state.users).toHaveLength(0);
    expect(pool.state.wallets).toHaveLength(0);
    expect(pool.state.ledgerEntries).toHaveLength(0);
    expect(pool.state.watchlists).toHaveLength(0);
  });

  it('rejects duplicate email registration and invalid bodies', async () => {
    await request(app).post('/api/auth/register').send({
      fullName: 'User One',
      email: 'dup@example.com',
      password: 'password123',
    });

    const dup = await request(app).post('/api/auth/register').send({
      fullName: 'User Two',
      email: 'dup@example.com',
      password: 'password123',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_EXISTS');

    const bad = await request(app).post('/api/auth/register').send({
      fullName: 'X',
      email: 'not-an-email',
      password: '123',
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('supports login, /me, wallet, ledger, and logout using httpOnly cookies', async () => {
    const agent = request.agent(app);

    const reg = await agent.post('/api/auth/register').send({
      fullName: 'Karan Mehta',
      email: 'karan@example.com',
      password: 'securePassword1',
    });
    expect(reg.status).toBe(201);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('karan@example.com');
    expect(me.body.user.password_hash).toBeUndefined();

    const wallet = await agent.get('/api/wallet');
    expect(wallet.status).toBe(200);
    expect(wallet.body.availablePaise).toBe('10000000');
    expect(wallet.body.blockedPaise).toBe('0');

    const ledger = await agent.get('/api/wallet/ledger?limit=10&offset=0');
    expect(ledger.status).toBe(200);
    expect(ledger.body.entries).toHaveLength(1);
    expect(ledger.body.entries[0].entryType).toBe('INITIAL_CREDIT');
    expect(ledger.body.pagination.total).toBe(1);

    await agent.post('/api/auth/logout').expect(200);
    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);

    const wrongPw = await agent.post('/api/auth/login').send({
      email: 'karan@example.com',
      password: 'wrong-password',
    });
    expect(wrongPw.status).toBe(401);

    const loginOk = await agent.post('/api/auth/login').send({
      email: 'karan@example.com',
      password: 'securePassword1',
    });
    expect(loginOk.status).toBe(200);
    expect(loginOk.body.wallet.availablePaise).toBe('10000000');
  });

  it('rejects disallowed CORS origins and enforces auth rate limiting', async () => {
    const blocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CORS_FORBIDDEN');

    const limitedApp = createApp({
      pool,
      config: TEST_CONFIG,
      logger: { info() {}, warn() {}, error() {}, debug() {} },
      rateLimits: { auth: { windowMs: 60_000, max: 2 } },
    });

    await request(limitedApp).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });
    await request(limitedApp).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });
    const third = await request(limitedApp).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });

  it('reports health status accurately', async () => {
    const ok = await request(app).get('/api/health');
    expect(ok.status).toBe(200);
    expect(ok.body.checks).toEqual({ db: 'ok', redis: 'ok' });

    pool.state.dbDown = true;
    const down = await request(app).get('/api/health');
    expect(down.status).toBe(503);
    expect(down.body.checks.db).toBe('down');
  });
});
