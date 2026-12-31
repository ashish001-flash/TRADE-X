import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../api/app.js';
import { createMatchingEngine, executeOrderOnce } from '../matcher.js';

/**
 * Transactional in-memory PostgreSQL model with real row-level locking queue
 * (`FOR UPDATE` waits, `FOR UPDATE SKIP LOCKED` skips locked rows),
 * terminal-order immutability check, unique idempotency key, and unique trade/fill indexes.
 */
function createLockingTestPool() {
  const db = {
    users: new Map(),
    wallets: new Map(),
    stocks: new Map(),
    orders: new Map(),
    holdings: new Map(),
    trades: new Map(),
    ledger: [],
    watchlists: new Map(),
  };

  const lockedOrders = new Set();
  const lockedWallets = new Set();
  const lockedHoldings = new Set();
  const orderWaiters = new Map();
  const walletWaiters = new Map();

  function acquireQueue(map, key) {
    return new Promise((resolve) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(resolve);
    });
  }

  function releaseQueue(set, map, key) {
    set.delete(key);
    const q = map.get(key);
    if (q && q.length > 0) {
      const next = q.shift();
      next();
    }
  }

  const holdingKey = (userId, symbol) => `${userId}:${symbol}`;

  async function exec(sql, params, txLocks) {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s === 'SELECT 1') return { rows: [{ ok: 1 }] };

    // USERS & AUTH
    if (s.startsWith('SELECT id FROM users WHERE email = $1')) {
      for (const u of db.users.values()) {
        if (u.email === params[0]) return { rows: [{ id: u.id }] };
      }
      return { rows: [] };
    }
    if (s.startsWith('INSERT INTO users')) {
      const u = {
        id: crypto.randomUUID(),
        email: params[0],
        full_name: params[1],
        password_hash: params[2],
        created_at: new Date().toISOString(),
      };
      db.users.set(u.id, u);
      return { rows: [{ id: u.id, email: u.email, full_name: u.full_name, created_at: u.created_at }] };
    }
    if (s.startsWith('INSERT INTO wallets')) {
      const w = {
        user_id: params[0],
        available_paise: String(params[1]),
        blocked_paise: '0',
        version: 1,
        updated_at: new Date().toISOString(),
      };
      db.wallets.set(w.user_id, w);
      return { rows: [structuredClone(w)] };
    }
    if (s.startsWith('INSERT INTO watchlists')) {
      const wl = { id: crypto.randomUUID(), user_id: params[0], name: 'Watchlist 1' };
      db.watchlists.set(wl.id, wl);
      return { rows: [wl] };
    }

    // STOCKS
    if (s.startsWith('SELECT symbol, last_price_paise FROM stocks WHERE symbol = $1') ||
        s.startsWith('SELECT last_price_paise FROM stocks WHERE symbol = $1')) {
      const st = db.stocks.get(params[0]);
      return { rows: st ? [structuredClone(st)] : [] };
    }

    // ORDERS
    if (s.startsWith('SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2')) {
      for (const o of db.orders.values()) {
        if (o.user_id === params[0] && o.idempotency_key === params[1]) {
          return { rows: [structuredClone(o)] };
        }
      }
      return { rows: [] };
    }
    if (s.startsWith("SELECT * FROM orders WHERE id = $1 AND status = 'OPEN' FOR UPDATE SKIP LOCKED")) {
      const id = params[0];
      const o = db.orders.get(id);
      if (!o || o.status !== 'OPEN') return { rows: [] };
      if (lockedOrders.has(id) && !txLocks.orders.has(id)) return { rows: [] };
      lockedOrders.add(id);
      txLocks.orders.add(id);
      // Small async yield to let concurrent workers race fairly
      await new Promise((r) => setImmediate(r));
      return { rows: [structuredClone(o)] };
    }
    if (s.startsWith('SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE')) {
      const id = params[0];
      while (lockedOrders.has(id) && !txLocks.orders.has(id)) {
        await acquireQueue(orderWaiters, id);
      }
      lockedOrders.add(id);
      txLocks.orders.add(id);
      const o = db.orders.get(id);
      return { rows: o && o.user_id === params[1] ? [structuredClone(o)] : [] };
    }
    if (s.includes("FROM orders o JOIN stocks s ON s.symbol = o.symbol WHERE o.status = 'OPEN'")) {
      const rows = [];
      for (const o of db.orders.values()) {
        if (o.status === 'OPEN') {
          const st = db.stocks.get(o.symbol);
          rows.push({
            id: o.id,
            symbol: o.symbol,
            side: o.side,
            order_type: o.order_type,
            limit_price_paise: o.limit_price_paise,
            last_price_paise: st.last_price_paise,
          });
        }
      }
      return { rows };
    }
    if (s.startsWith('INSERT INTO orders')) {
      const isBuy = s.includes("0, 'OPEN'");
      const order = {
        id: crypto.randomUUID(),
        user_id: params[0],
        symbol: params[1],
        side: params[2],
        order_type: params[3],
        quantity: params[4],
        limit_price_paise: params[5] !== null ? String(params[5]) : null,
        blocked_paise: isBuy ? String(params[6]) : '0',
        blocked_quantity: isBuy ? 0 : params[6],
        executed_price_paise: null,
        status: 'OPEN',
        rejection_reason: null,
        idempotency_key: params[7],
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        executed_at: null,
      };
      if (order.idempotency_key) {
        for (const existing of db.orders.values()) {
          if (existing.user_id === order.user_id && existing.idempotency_key === order.idempotency_key) {
            const err = new Error('duplicate key');
            err.code = '23505';
            throw err;
          }
        }
      }
      db.orders.set(order.id, order);
      return { rows: [structuredClone(order)] };
    }
    if (s.startsWith("UPDATE orders SET status = 'EXECUTED'")) {
      const [execPrice, id, version] = params;
      const o = db.orders.get(id);
      if (!o || o.status !== 'OPEN' || o.version !== version) return { rows: [] };
      o.status = 'EXECUTED';
      o.executed_price_paise = String(execPrice);
      o.blocked_paise = '0';
      o.blocked_quantity = 0;
      o.executed_at = new Date().toISOString();
      o.version += 1;
      o.updated_at = new Date().toISOString();
      return { rows: [structuredClone(o)] };
    }
    if (s.startsWith("UPDATE orders SET status = 'REJECTED'")) {
      const [id, version] = params;
      const o = db.orders.get(id);
      if (!o || o.status !== 'OPEN' || o.version !== version) return { rows: [] };
      o.status = 'REJECTED';
      o.rejection_reason = s.includes('HOLDINGS')
        ? 'INSUFFICIENT_HOLDINGS_ON_EXECUTION'
        : 'INSUFFICIENT_FUNDS_ON_EXECUTION';
      o.blocked_paise = '0';
      o.blocked_quantity = 0;
      o.version += 1;
      o.updated_at = new Date().toISOString();
      return { rows: [structuredClone(o)] };
    }
    if (s.startsWith("UPDATE orders SET status = 'CANCELLED'")) {
      const [id, version] = params;
      const o = db.orders.get(id);
      if (!o || o.status !== 'OPEN' || o.version !== version) return { rows: [] };
      o.status = 'CANCELLED';
      o.blocked_paise = '0';
      o.blocked_quantity = 0;
      o.version += 1;
      o.updated_at = new Date().toISOString();
      return { rows: [structuredClone(o)] };
    }

    // WALLETS
    if (s.startsWith('SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE')) {
      const userId = params[0];
      while (lockedWallets.has(userId) && !txLocks.wallets.has(userId)) {
        await acquireQueue(walletWaiters, userId);
      }
      lockedWallets.add(userId);
      txLocks.wallets.add(userId);
      await new Promise((r) => setImmediate(r));
      const w = db.wallets.get(userId);
      return { rows: w ? [structuredClone(w)] : [] };
    }
    if (s.startsWith('UPDATE wallets SET available_paise = $1, blocked_paise = $2')) {
      const [avail, blocked, userId, version] = params;
      if (BigInt(avail) < 0n || BigInt(blocked) < 0n) {
        const err = new Error('CHECK violation: negative wallet balance');
        err.code = '23514';
        throw err;
      }
      const w = db.wallets.get(userId);
      if (!w || w.version !== version) return { rows: [] };
      w.available_paise = String(avail);
      w.blocked_paise = String(blocked);
      w.version += 1;
      return { rows: [structuredClone(w)] };
    }
    if (s.startsWith('UPDATE wallets SET available_paise = $1, version = version + 1')) {
      const [avail, userId, version] = params;
      const w = db.wallets.get(userId);
      if (!w || w.version !== version) return { rows: [] };
      w.available_paise = String(avail);
      w.version += 1;
      return { rows: [structuredClone(w)] };
    }

    // HOLDINGS
    if (s.includes('FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE')) {
      const k = holdingKey(params[0], params[1]);
      lockedHoldings.add(k);
      txLocks.holdings.add(k);
      const h = db.holdings.get(k);
      return { rows: h ? [structuredClone(h)] : [] };
    }
    if (s.startsWith('INSERT INTO holdings')) {
      const [userId, symbol, qty, avgPrice] = params;
      const h = {
        user_id: userId,
        symbol,
        quantity: qty,
        blocked_quantity: 0,
        avg_price_paise: String(avgPrice),
        realised_pnl_paise: '0',
        version: 1,
      };
      db.holdings.set(holdingKey(userId, symbol), h);
      return { rows: [structuredClone(h)] };
    }
    if (s.startsWith('UPDATE holdings SET blocked_quantity = blocked_quantity + $1')) {
      const [delta, userId, symbol, version] = params;
      const h = db.holdings.get(holdingKey(userId, symbol));
      if (!h || h.version !== version) return { rows: [] };
      h.blocked_quantity += delta;
      if (h.blocked_quantity < 0 || h.blocked_quantity > h.quantity) {
        throw new Error('CHECK violation: blocked_quantity bounds');
      }
      h.version += 1;
      return { rows: [structuredClone(h)] };
    }
    if (s.startsWith('UPDATE holdings SET quantity = $1, avg_price_paise = $2')) {
      const [qty, avg, userId, symbol, version] = params;
      const h = db.holdings.get(holdingKey(userId, symbol));
      if (!h || h.version !== version) return { rows: [] };
      h.quantity = qty;
      h.avg_price_paise = String(avg);
      h.version += 1;
      return { rows: [structuredClone(h)] };
    }
    if (s.startsWith('UPDATE holdings SET quantity = $1, blocked_quantity = $2, realised_pnl_paise = $3')) {
      const [qty, blocked, realised, userId, symbol, version] = params;
      const h = db.holdings.get(holdingKey(userId, symbol));
      if (!h || h.version !== version) return { rows: [] };
      h.quantity = qty;
      h.blocked_quantity = blocked;
      h.realised_pnl_paise = String(realised);
      h.version += 1;
      return { rows: [structuredClone(h)] };
    }

    // TRADES
    if (s.startsWith('INSERT INTO trades')) {
      const orderId = params[0];
      if (db.trades.has(orderId)) {
        const err = new Error('duplicate trade order_id');
        err.code = '23505';
        throw err;
      }
      const isSell = s.includes("'SELL'");
      const trade = {
        id: crypto.randomUUID(),
        order_id: orderId,
        user_id: params[1],
        symbol: params[2],
        side: isSell ? 'SELL' : 'BUY',
        quantity: params[3],
        price_paise: String(params[4]),
        total_paise: String(params[5]),
        realised_pnl_paise: isSell ? String(params[6]) : '0',
      };
      db.trades.set(orderId, trade);
      return { rows: [trade] };
    }

    // LEDGER
    if (s.startsWith('INSERT INTO ledger_entries')) {
      let entryType = 'ORDER_BLOCK';
      const match = /'(INITIAL_CREDIT|ORDER_BLOCK|ORDER_RELEASE|ORDER_FILL_BUY|ORDER_FILL_SELL|ORDER_REJECT_RELEASE|ORDER_CANCEL_RELEASE)'/.exec(s);
      if (match) entryType = match[1];

      const isInit = entryType === 'INITIAL_CREDIT';
      const row = isInit
        ? {
            id: crypto.randomUUID(),
            user_id: params[0],
            order_id: null,
            entry_type: entryType,
            delta_available_paise: String(params[1]),
            delta_blocked_paise: '0',
            balance_after_available_paise: String(params[1]),
            balance_after_blocked_paise: '0',
            description: params[2],
          }
        : entryType === 'ORDER_RELEASE' || entryType === 'ORDER_FILL_SELL'
          ? {
              id: crypto.randomUUID(),
              user_id: params[0],
              order_id: params[1],
              entry_type: entryType,
              delta_available_paise: String(params[2]),
              delta_blocked_paise: '0',
              balance_after_available_paise: String(params[3]),
              balance_after_blocked_paise: String(params[4]),
              description: params[5],
            }
          : {
              id: crypto.randomUUID(),
              user_id: params[0],
              order_id: params[1],
              entry_type: entryType,
              delta_available_paise: String(params[2]),
              delta_blocked_paise: String(params[3]),
              balance_after_available_paise: String(params[4]),
              balance_after_blocked_paise: String(params[5]),
              description: params[6],
            };

      if (entryType === 'ORDER_FILL_BUY' || entryType === 'ORDER_FILL_SELL') {
        const dup = db.ledger.some((l) => l.order_id === row.order_id && l.entry_type === row.entry_type);
        if (dup) {
          const err = new Error('duplicate fill ledger');
          err.code = '23505';
          throw err;
        }
      }
      db.ledger.push(row);
      return { rows: [row] };
    }

    throw new Error(`Unhandled SQL in locking test pool: ${s}`);
  }

  return {
    db,
    query: (sql, params) => exec(sql, params, { orders: new Set(), wallets: new Set(), holdings: new Set() }),
    async connect() {
      const txLocks = { orders: new Set(), wallets: new Set(), holdings: new Set() };
      const releaseAll = () => {
        for (const id of txLocks.orders) releaseQueue(lockedOrders, orderWaiters, id);
        for (const id of txLocks.wallets) releaseQueue(lockedWallets, walletWaiters, id);
        for (const k of txLocks.holdings) lockedHoldings.delete(k);
        txLocks.orders.clear();
        txLocks.wallets.clear();
        txLocks.holdings.clear();
      };
      return {
        async query(sql, params = []) {
          const cmd = sql.trim().toUpperCase();
          if (cmd === 'BEGIN') return { rows: [] };
          if (cmd === 'COMMIT' || cmd === 'ROLLBACK') {
            releaseAll();
            return { rows: [] };
          }
          return exec(sql, params, txLocks);
        },
        release() {
          releaseAll();
        },
      };
    },
  };
}

const TEST_CONFIG = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-jwt-secret-concurrency-suite-123456',
  CLIENT_URL: 'http://localhost:5173',
};

describe('Required TradeX Concurrency & Correctness Tests', () => {
  let pool;
  let app;
  let agent;

  beforeEach(async () => {
    pool = createLockingTestPool();
    pool.db.stocks.set('RELIANCE', {
      symbol: 'RELIANCE',
      last_price_paise: '600000', // ₹6,000.00
    });
    pool.db.stocks.set('INFY', {
      symbol: 'INFY',
      last_price_paise: '150000', // ₹1,500.00
    });
    app = createApp({
      pool,
      config: TEST_CONFIG,
      logger: { info() {}, warn() {}, error() {}, debug() {} },
      rateLimits: { auth: { windowMs: 60_000, max: 100 }, orders: { windowMs: 60_000, max: 100 } },
    });
    agent = request.agent(app);
    await agent.post('/api/auth/register').send({
      fullName: 'Trader One',
      email: 'trader1@example.com',
      password: 'strongPassword1',
    });
  });

  it('1. Two simultaneous buys exceeding balance: exactly one succeeds', async () => {
    // Wallet = ₹1,00,000 (10,000,000 paise). Each order = 10 × ₹6,000 = ₹60,000 (6,000,000 paise).
    const [r1, r2] = await Promise.all([
      agent.post('/api/orders').send({
        symbol: 'RELIANCE',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 10,
        limitPricePaise: '600000',
      }),
      agent.post('/api/orders').send({
        symbol: 'RELIANCE',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 10,
        limitPricePaise: '600000',
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const [wallet] = pool.db.wallets.values();
    expect(BigInt(wallet.available_paise)).toBe(4_000_000n);
    expect(BigInt(wallet.blocked_paise)).toBe(6_000_000n);
    expect(pool.db.orders.size).toBe(1);
  });

  it('2. Two engines processing the same order concurrently: executes exactly once', async () => {
    const res = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 10,
      limitPricePaise: '150000',
    });
    const orderId = res.body.order.id;

    // Two concurrent matching engines attempt execution at ₹1,490.00 (below limit)
    const [exec1, exec2] = await Promise.all([
      executeOrderOnce(pool, orderId, '149000'),
      executeOrderOnce(pool, orderId, '149000'),
    ]);

    const winners = [exec1, exec2].filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0].order.status).toBe('EXECUTED');
    expect(winners[0].order.executedPricePaise).toBe('149000');

    expect(pool.db.trades.size).toBe(1);
    const fillRows = pool.db.ledger.filter((l) => l.entry_type === 'ORDER_FILL_BUY');
    expect(fillRows).toHaveLength(1);

    // Unused blocked released: blocked 1,500,000 - fill 1,490,000 = 10,000 released
    const [wallet] = pool.db.wallets.values();
    expect(BigInt(wallet.available_paise)).toBe(8_510_000n);
    expect(BigInt(wallet.blocked_paise)).toBe(0n);
  });

  it('3. Cancel racing execution: exactly one wins and funds stay reconciled', async () => {
    const res = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 5,
      limitPricePaise: '150000', // blocks 750,000 paise
    });
    const orderId = res.body.order.id;

    const [cancelRes, execRes] = await Promise.all([
      agent.delete(`/api/orders/${orderId}`),
      executeOrderOnce(pool, orderId, '150000'),
    ]);

    const cancelWon = cancelRes.status === 200;
    const execWon = Boolean(execRes);
    expect(cancelWon !== execWon).toBe(true); // strict XOR

    const [wallet] = pool.db.wallets.values();
    expect(BigInt(wallet.blocked_paise)).toBe(0n);
    if (cancelWon) {
      expect(BigInt(wallet.available_paise)).toBe(10_000_000n);
      expect(pool.db.trades.size).toBe(0);
    } else {
      expect(BigInt(wallet.available_paise)).toBe(9_250_000n);
      expect(pool.db.trades.size).toBe(1);
    }
  });

  it('4. Repeated Idempotency-Key returns original order without duplicates', async () => {
    const key = 'idem-order-key-123';
    const first = await agent
      .post('/api/orders')
      .set('Idempotency-Key', key)
      .send({
        symbol: 'INFY',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 2,
        limitPricePaise: '150000',
      });
    const second = await agent
      .post('/api/orders')
      .set('Idempotency-Key', key)
      .send({
        symbol: 'INFY',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 2,
        limitPricePaise: '150000',
      });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers['x-idempotent-replay']).toBe('true');
    expect(second.body.order.id).toBe(first.body.order.id);
    expect(pool.db.orders.size).toBe(1);
    const [wallet] = pool.db.wallets.values();
    expect(BigInt(wallet.blocked_paise)).toBe(300_000n);
  });

  it('5. Engine restart with OPEN orders loads and executes them on startup sweep', async () => {
    const res = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 4,
      limitPricePaise: '150000',
    });
    const orderId = res.body.order.id;

    // Market moves down while engine is offline / Redis drops tick
    pool.db.stocks.get('INFY').last_price_paise = '148000';

    const restartedEngine = createMatchingEngine({
      pool,
      logger: { info() {}, warn() {}, error() {}, debug() {} },
      sweepIntervalMs: 60_000,
    });
    const executed = await restartedEngine.sweepOpenOrders();
    expect(executed).toHaveLength(1);
    expect(executed[0].order.id).toBe(orderId);
    expect(executed[0].order.status).toBe('EXECUTED');
    expect(executed[0].order.executedPricePaise).toBe('148000');
  });

  it('6. Rejects BUY MARKET when fill exceeds blocked + available funds and calculates exact P&L / avg price', async () => {
    // Buy 10 INFY @ ₹1,500 -> avg ₹1,500
    const b1 = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 10,
      limitPricePaise: '150000',
    });
    await executeOrderOnce(pool, b1.body.order.id, '150000');

    // Buy 10 INFY @ ₹1,700 -> avg ₹1,600
    const b2 = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 10,
      limitPricePaise: '170000',
    });
    await executeOrderOnce(pool, b2.body.order.id, '170000');

    const [holding] = pool.db.holdings.values();
    expect(holding.quantity).toBe(20);
    expect(holding.avg_price_paise).toBe('160000');

    // Sell 5 INFY @ ₹1,800 -> realised P&L = (180000 - 160000) * 5 = +100,000 paise (₹1,000)
    const s1 = await agent.post('/api/orders').send({
      symbol: 'INFY',
      side: 'SELL',
      orderType: 'LIMIT',
      quantity: 5,
      limitPricePaise: '175000',
    });
    const sellExec = await executeOrderOnce(pool, s1.body.order.id, '180000');
    expect(sellExec.order.status).toBe('EXECUTED');
    expect(BigInt(holding.realised_pnl_paise)).toBe(100_000n);
    expect(holding.quantity).toBe(15);
    expect(holding.blocked_quantity).toBe(0);

    // Market buy exceeding available+blocked on sharp price spike -> REJECTED + released
    const mkt = await agent.post('/api/orders').send({
      symbol: 'RELIANCE',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 12, // blocks 12*600000*1.02 = 7,344,000 paise (fits wallet 7,700,000)
    });
    expect(mkt.status).toBe(201);
    const rej = await executeOrderOnce(pool, mkt.body.order.id, '900000'); // fill 10,800,000 > wallet
    expect(rej.event).toBe('REJECTED');
    expect(rej.order.status).toBe('REJECTED');
    const [wallet] = pool.db.wallets.values();
    expect(BigInt(wallet.blocked_paise)).toBe(0n);
    expect(BigInt(wallet.available_paise)).toBe(7_700_000n);
  });
});
