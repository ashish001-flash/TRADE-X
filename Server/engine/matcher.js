import { formatOrderRow } from '../api/routes/orders.js';
import { CHANNELS } from '../shared/channels.js';
import {
  OptimisticLockError,
  withRetryOnConflict,
  withTransaction,
} from '../shared/db.js';
import {
  calcFillCostPaise,
  calcRealisedPnlPaise,
  calcWeightedAvgPricePaise,
  isOrderEligibleToFill,
} from '../shared/money.js';
import { safePublish } from '../shared/redis.js';

/**
 * Attempt to execute a single OPEN order at `fillPricePaise` inside one DB transaction.
 * Uses `FOR UPDATE SKIP LOCKED` + optimistic version checks so two concurrent engines
 * or a concurrent cancel can never execute the same order twice.
 */
export async function executeOrderOnce(pool, orderId, fillPricePaiseRaw, { redisPublisher = null, logger = null } = {}) {
  const fillPricePaise = BigInt(fillPricePaiseRaw);

  const outcome = await withRetryOnConflict(() =>
    withTransaction(async (client) => {
      // Claim exclusively; skip if another engine/cancel holds the lock
      const orderRes = await client.query(
        `SELECT * FROM orders
         WHERE id = $1 AND status = 'OPEN'
         FOR UPDATE SKIP LOCKED`,
        [orderId]
      );
      if (orderRes.rows.length === 0) {
        return null; // Already executed, cancelled, rejected, or locked by another worker
      }

      const order = orderRes.rows[0];
      const eligible = isOrderEligibleToFill(
        {
          side: order.side,
          orderType: order.order_type,
          limitPricePaise: order.limit_price_paise,
        },
        fillPricePaise
      );
      if (!eligible) {
        return null;
      }

      const qty = Number(order.quantity);

      if (order.side === 'BUY') {
        const walletRes = await client.query(
          'SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE',
          [order.user_id]
        );
        if (walletRes.rows.length === 0) {
          throw new Error(`Wallet missing for user ${order.user_id}`);
        }
        const wallet = walletRes.rows[0];
        const avail = BigInt(wallet.available_paise);
        const totalBlocked = BigInt(wallet.blocked_paise);
        const orderBlocked = BigInt(order.blocked_paise);
        const fillCost = calcFillCostPaise(qty, fillPricePaise);

        // If simulated fill price exceeds blocked + available funds -> REJECT and release blocked
        if (fillCost > orderBlocked + avail) {
          const afterAvail = avail + orderBlocked;
          const afterBlocked = totalBlocked - orderBlocked;

          const wUpd = await client.query(
            `UPDATE wallets
             SET available_paise = $1,
                 blocked_paise = $2,
                 version = version + 1,
                 updated_at = NOW()
             WHERE user_id = $3 AND version = $4
             RETURNING version`,
            [afterAvail.toString(), afterBlocked.toString(), order.user_id, wallet.version]
          );
          if (wUpd.rows.length === 0) {
            throw new OptimisticLockError('Wallet conflict on BUY reject');
          }

          await client.query(
            `INSERT INTO ledger_entries (
              user_id, order_id, entry_type,
              delta_available_paise, delta_blocked_paise,
              balance_after_available_paise, balance_after_blocked_paise,
              description
            ) VALUES ($1, $2, 'ORDER_REJECT_RELEASE', $3, $4, $5, $6, $7)`,
            [
              order.user_id,
              order.id,
              orderBlocked.toString(),
              (-orderBlocked).toString(),
              afterAvail.toString(),
              afterBlocked.toString(),
              `Rejected BUY ${qty} ${order.symbol}: fill cost exceeds available + blocked funds`,
            ]
          );

          const ordUpd = await client.query(
            `UPDATE orders
             SET status = 'REJECTED',
                 rejection_reason = 'INSUFFICIENT_FUNDS_ON_EXECUTION',
                 blocked_paise = 0,
                 version = version + 1,
                 updated_at = NOW()
             WHERE id = $1 AND version = $2 AND status = 'OPEN'
             RETURNING *`,
            [order.id, order.version]
          );
          if (ordUpd.rows.length === 0) {
            throw new OptimisticLockError('Order conflict on BUY reject');
          }
          return { event: 'REJECTED', order: ordUpd.rows[0] };
        }

        const extraNeeded = fillCost > orderBlocked ? fillCost - orderBlocked : 0n;
        const releaseUnused = orderBlocked > fillCost ? orderBlocked - fillCost : 0n;
        const afterAvail = avail + releaseUnused - extraNeeded;
        const afterBlocked = totalBlocked - orderBlocked;

        const wUpd = await client.query(
          `UPDATE wallets
           SET available_paise = $1,
               blocked_paise = $2,
               version = version + 1,
               updated_at = NOW()
           WHERE user_id = $3 AND version = $4
           RETURNING version`,
          [afterAvail.toString(), afterBlocked.toString(), order.user_id, wallet.version]
        );
        if (wUpd.rows.length === 0) {
          throw new OptimisticLockError('Wallet conflict on BUY fill');
        }

        // Write fill ledger row (unique partial index guards against double execution)
        const fillAfterAvail = avail - extraNeeded;
        await client.query(
          `INSERT INTO ledger_entries (
            user_id, order_id, entry_type,
            delta_available_paise, delta_blocked_paise,
            balance_after_available_paise, balance_after_blocked_paise,
            description
          ) VALUES ($1, $2, 'ORDER_FILL_BUY', $3, $4, $5, $6, $7)`,
          [
            order.user_id,
            order.id,
            (-extraNeeded).toString(),
            (-orderBlocked).toString(),
            (releaseUnused > 0n ? avail : fillAfterAvail).toString(),
            afterBlocked.toString(),
            `Executed BUY ${qty} ${order.symbol} @ ${fillPricePaise} paise`,
          ]
        );

        if (releaseUnused > 0n) {
          await client.query(
            `INSERT INTO ledger_entries (
              user_id, order_id, entry_type,
              delta_available_paise, delta_blocked_paise,
              balance_after_available_paise, balance_after_blocked_paise,
              description
            ) VALUES ($1, $2, 'ORDER_RELEASE', $3, 0, $4, $5, $6)`,
            [
              order.user_id,
              order.id,
              releaseUnused.toString(),
              afterAvail.toString(),
              afterBlocked.toString(),
              `Released unused blocked funds for BUY ${qty} ${order.symbol}`,
            ]
          );
        }

        // Upsert holding with integer weighted average price
        const holdingRes = await client.query(
          `SELECT quantity, blocked_quantity, avg_price_paise, realised_pnl_paise, version
           FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE`,
          [order.user_id, order.symbol]
        );
        if (holdingRes.rows.length === 0) {
          await client.query(
            `INSERT INTO holdings (
              user_id, symbol, quantity, blocked_quantity, avg_price_paise, realised_pnl_paise, version
            ) VALUES ($1, $2, $3, 0, $4, 0, 1)`,
            [order.user_id, order.symbol, qty, fillPricePaise.toString()]
          );
        } else {
          const h = holdingRes.rows[0];
          const oldQty = Number(h.quantity);
          const newQty = oldQty + qty;
          const newAvg = calcWeightedAvgPricePaise(oldQty, h.avg_price_paise, qty, fillPricePaise);
          const hUpd = await client.query(
            `UPDATE holdings
             SET quantity = $1,
                 avg_price_paise = $2,
                 version = version + 1,
                 updated_at = NOW()
             WHERE user_id = $3 AND symbol = $4 AND version = $5
             RETURNING version`,
            [newQty, newAvg.toString(), order.user_id, order.symbol, h.version]
          );
          if (hUpd.rows.length === 0) {
            throw new OptimisticLockError('Holding conflict on BUY fill');
          }
        }

        await client.query(
          `INSERT INTO trades (
            order_id, user_id, symbol, side, quantity, price_paise, total_paise, realised_pnl_paise
          ) VALUES ($1, $2, $3, 'BUY', $4, $5, $6, 0)`,
          [order.id, order.user_id, order.symbol, qty, fillPricePaise.toString(), fillCost.toString()]
        );

        const ordUpd = await client.query(
          `UPDATE orders
           SET status = 'EXECUTED',
               executed_price_paise = $1,
               blocked_paise = 0,
               executed_at = NOW(),
               version = version + 1,
               updated_at = NOW()
           WHERE id = $2 AND version = $3 AND status = 'OPEN'
           RETURNING *`,
          [fillPricePaise.toString(), order.id, order.version]
        );
        if (ordUpd.rows.length === 0) {
          throw new OptimisticLockError('Order conflict on BUY fill');
        }
        return { event: 'EXECUTED', order: ordUpd.rows[0] };
      }

      // SELL execution
      const holdingRes = await client.query(
        `SELECT quantity, blocked_quantity, avg_price_paise, realised_pnl_paise, version
         FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE`,
        [order.user_id, order.symbol]
      );
      if (holdingRes.rows.length === 0 || Number(holdingRes.rows[0].quantity) < qty) {
        const ordUpd = await client.query(
          `UPDATE orders
           SET status = 'REJECTED',
               rejection_reason = 'INSUFFICIENT_HOLDINGS_ON_EXECUTION',
               blocked_quantity = 0,
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1 AND version = $2 AND status = 'OPEN'
           RETURNING *`,
          [order.id, order.version]
        );
        if (ordUpd.rows.length === 0) {
          throw new OptimisticLockError('Order conflict on SELL reject');
        }
        return { event: 'REJECTED', order: ordUpd.rows[0] };
      }

      const h = holdingRes.rows[0];
      const proceeds = calcFillCostPaise(qty, fillPricePaise);
      const realisedPnl = calcRealisedPnlPaise(qty, h.avg_price_paise, fillPricePaise);
      const newQty = Number(h.quantity) - qty;
      const newBlockedQty = Math.max(0, Number(h.blocked_quantity) - Number(order.blocked_quantity));
      const newRealisedTotal = BigInt(h.realised_pnl_paise) + realisedPnl;

      const hUpd = await client.query(
        `UPDATE holdings
         SET quantity = $1,
             blocked_quantity = $2,
             realised_pnl_paise = $3,
             version = version + 1,
             updated_at = NOW()
         WHERE user_id = $4 AND symbol = $5 AND version = $6
         RETURNING version`,
        [newQty, newBlockedQty, newRealisedTotal.toString(), order.user_id, order.symbol, h.version]
      );
      if (hUpd.rows.length === 0) {
        throw new OptimisticLockError('Holding conflict on SELL fill');
      }

      const walletRes = await client.query(
        'SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE',
        [order.user_id]
      );
      const wallet = walletRes.rows[0];
      const afterAvail = BigInt(wallet.available_paise) + proceeds;
      const afterBlocked = BigInt(wallet.blocked_paise);

      const wUpd = await client.query(
        `UPDATE wallets
         SET available_paise = $1,
             version = version + 1,
             updated_at = NOW()
         WHERE user_id = $2 AND version = $3
         RETURNING version`,
        [afterAvail.toString(), order.user_id, wallet.version]
      );
      if (wUpd.rows.length === 0) {
        throw new OptimisticLockError('Wallet conflict on SELL fill');
      }

      await client.query(
        `INSERT INTO ledger_entries (
          user_id, order_id, entry_type,
          delta_available_paise, delta_blocked_paise,
          balance_after_available_paise, balance_after_blocked_paise,
          description
        ) VALUES ($1, $2, 'ORDER_FILL_SELL', $3, 0, $4, $5, $6)`,
        [
          order.user_id,
          order.id,
          proceeds.toString(),
          afterAvail.toString(),
          afterBlocked.toString(),
          `Executed SELL ${qty} ${order.symbol} @ ${fillPricePaise} paise`,
        ]
      );

      await client.query(
        `INSERT INTO trades (
          order_id, user_id, symbol, side, quantity, price_paise, total_paise, realised_pnl_paise
        ) VALUES ($1, $2, $3, 'SELL', $4, $5, $6, $7)`,
        [
          order.id,
          order.user_id,
          order.symbol,
          qty,
          fillPricePaise.toString(),
          proceeds.toString(),
          realisedPnl.toString(),
        ]
      );

      const ordUpd = await client.query(
        `UPDATE orders
         SET status = 'EXECUTED',
             executed_price_paise = $1,
             blocked_quantity = 0,
             executed_at = NOW(),
             version = version + 1,
             updated_at = NOW()
         WHERE id = $2 AND version = $3 AND status = 'OPEN'
         RETURNING *`,
        [fillPricePaise.toString(), order.id, order.version]
      );
      if (ordUpd.rows.length === 0) {
        throw new OptimisticLockError('Order conflict on SELL fill');
      }
      return { event: 'EXECUTED', order: ordUpd.rows[0] };
    }, pool)
  );

  if (!outcome) return null;

  const formatted = formatOrderRow(outcome.order);
  await safePublish(
    redisPublisher,
    CHANNELS.ordersUser(formatted.userId),
    { event: outcome.event, order: formatted },
    logger
  );
  return { event: outcome.event, order: formatted };
}

export function createMatchingEngine({
  pool,
  redisPublisher = null,
  redisSubscriber = null,
  logger,
  sweepIntervalMs = 1000,
}) {
  let sweepTimer = null;
  let sweeping = false;

  async function sweepOpenOrders() {
    if (sweeping) return [];
    sweeping = true;
    try {
      const res = await pool.query(
        `SELECT o.id, o.symbol, o.side, o.order_type, o.limit_price_paise, s.last_price_paise
         FROM orders o
         JOIN stocks s ON s.symbol = o.symbol
         WHERE o.status = 'OPEN'
         ORDER BY o.created_at ASC`
      );
      const results = [];
      for (const row of res.rows) {
        if (
          isOrderEligibleToFill(
            {
              side: row.side,
              orderType: row.order_type,
              limitPricePaise: row.limit_price_paise,
            },
            row.last_price_paise
          )
        ) {
          const outcome = await executeOrderOnce(pool, row.id, row.last_price_paise, {
            redisPublisher,
            logger,
          });
          if (outcome) results.push(outcome);
        }
      }
      return results;
    } finally {
      sweeping = false;
    }
  }

  async function handleTick(rawMessage) {
    let tick;
    try {
      tick = JSON.parse(rawMessage);
    } catch {
      return;
    }
    if (!tick?.symbol || !tick?.pricePaise) return;
    const res = await pool.query(
      `SELECT id, side, order_type, limit_price_paise
       FROM orders
       WHERE symbol = $1 AND status = 'OPEN'
       ORDER BY created_at ASC`,
      [tick.symbol]
    );
    for (const row of res.rows) {
      if (
        isOrderEligibleToFill(
          {
            side: row.side,
            orderType: row.order_type,
            limitPricePaise: row.limit_price_paise,
          },
          tick.pricePaise
        )
      ) {
        await executeOrderOnce(pool, row.id, tick.pricePaise, { redisPublisher, logger });
      }
    }
  }

  async function handleOrderEvent(rawMessage) {
    let evt;
    try {
      evt = JSON.parse(rawMessage);
    } catch {
      return;
    }
    if (!evt?.orderId || evt.event === 'CANCELLED') return;
    const res = await pool.query(
      `SELECT o.id, o.side, o.order_type, o.limit_price_paise, s.last_price_paise
       FROM orders o
       JOIN stocks s ON s.symbol = o.symbol
       WHERE o.id = $1 AND o.status = 'OPEN'`,
      [evt.orderId]
    );
    if (res.rows.length === 0) return;
    const row = res.rows[0];
    if (
      isOrderEligibleToFill(
        {
          side: row.side,
          orderType: row.order_type,
          limitPricePaise: row.limit_price_paise,
        },
        row.last_price_paise
      )
    ) {
      await executeOrderOnce(pool, row.id, row.last_price_paise, { redisPublisher, logger });
    }
  }

  async function start() {
    // Load & sweep all OPEN orders immediately on startup (Postgres is source of truth)
    await sweepOpenOrders();

    if (redisSubscriber) {
      await redisSubscriber.subscribe(CHANNELS.ticksAll, (msg) => {
        handleTick(msg).catch((err) => logger.error('Engine tick handler failed', { err }));
      });
      await redisSubscriber.subscribe(CHANNELS.orderEvents, (msg) => {
        handleOrderEvent(msg).catch((err) => logger.error('Engine order event failed', { err }));
      });
    }

    sweepTimer = setInterval(() => {
      sweepOpenOrders().catch((err) => logger.error('Engine periodic sweep failed', { err }));
    }, sweepIntervalMs);
    logger.info('Order matching engine started', { sweepIntervalMs });
  }

  function stop() {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
  }

  return {
    sweepOpenOrders,
    handleTick,
    handleOrderEvent,
    start,
    stop,
  };
}
