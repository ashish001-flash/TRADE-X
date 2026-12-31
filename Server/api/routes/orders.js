import { Router } from 'express';
import { CHANNELS } from '../../shared/channels.js';
import {
  OptimisticLockError,
  withRetryOnConflict,
  withTransaction,
} from '../../shared/db.js';
import {
  calcLimitBuyBlockPaise,
  calcMarketBuyBlockPaise,
  paiseToJson,
} from '../../shared/money.js';
import { safePublish } from '../../shared/redis.js';
import {
  createOrderSchema,
  modifyOrderSchema,
  ordersQuerySchema,
  uuidParamSchema,
} from '../../shared/validation.js';
import {
  AppError,
  asyncHandler,
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../middleware/errors.js';

export function formatOrderRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    symbol: row.symbol,
    side: row.side,
    orderType: row.order_type,
    quantity: row.quantity,
    limitPricePaise: row.limit_price_paise !== null ? paiseToJson(row.limit_price_paise) : null,
    blockedPaise: paiseToJson(row.blocked_paise ?? 0),
    blockedQuantity: row.blocked_quantity ?? 0,
    executedPricePaise:
      row.executed_price_paise !== null ? paiseToJson(row.executed_price_paise) : null,
    status: row.status,
    rejectionReason: row.rejection_reason ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    executedAt: row.executed_at ?? null,
  };
}

export function createOrdersRouter({ pool, redisClient, logger, requireAuth, orderLimiter }) {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    validateQuery(ordersQuerySchema),
    asyncHandler(async (req, res) => {
      const { status, limit, offset } = req.validatedQuery;
      const params = [req.user.id];
      let where = 'WHERE user_id = $1';
      if (status) {
        params.push(status);
        where += ` AND status = $${params.length}`;
      }
      params.push(limit, offset);

      const [rowsRes, countRes] = await Promise.all([
        pool.query(
          `SELECT * FROM orders ${where}
           ORDER BY created_at DESC, id DESC
           LIMIT $${params.length - 1} OFFSET $${params.length}`,
          params
        ),
        pool.query(
          `SELECT COUNT(*)::int AS total FROM orders ${where}`,
          status ? [req.user.id, status] : [req.user.id]
        ),
      ]);

      return res.json({
        orders: rowsRes.rows.map(formatOrderRow),
        pagination: {
          limit,
          offset,
          total: countRes.rows[0]?.total ?? 0,
        },
      });
    })
  );

  router.get(
    '/:id',
    validateUuidParam('id', uuidParamSchema),
    asyncHandler(async (req, res) => {
      const result = await pool.query(
        'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
        [req.params.id, req.user.id]
      );
      if (result.rows.length === 0) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
      }
      return res.json({ order: formatOrderRow(result.rows[0]) });
    })
  );

  router.post(
    '/',
    orderLimiter,
    validateBody(createOrderSchema),
    asyncHandler(async (req, res) => {
      const { symbol, side, orderType, quantity, limitPricePaise } = req.validatedBody;
      const rawIdemKey = req.get('Idempotency-Key')?.trim() || null;
      if (rawIdemKey && rawIdemKey.length > 128) {
        throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be <= 128 characters');
      }

      const outcome = await withRetryOnConflict(() =>
        withTransaction(async (client) => {
          // 1. Check idempotency key first
          if (rawIdemKey) {
            const existing = await client.query(
              'SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2',
              [req.user.id, rawIdemKey]
            );
            if (existing.rows.length > 0) {
              return { order: existing.rows[0], replayed: true };
            }
          }

          // 2. Verify stock exists and get simulated last price
          const stockRes = await client.query(
            'SELECT symbol, last_price_paise FROM stocks WHERE symbol = $1',
            [symbol]
          );
          if (stockRes.rows.length === 0) {
            throw new AppError(404, 'STOCK_NOT_FOUND', `Stock ${symbol} not found`);
          }
          const lastPricePaise = BigInt(stockRes.rows[0].last_price_paise);

          let blockedPaise = 0n;
          let blockedQuantity = 0;

          if (side === 'BUY') {
            blockedPaise =
              orderType === 'LIMIT'
                ? calcLimitBuyBlockPaise(quantity, limitPricePaise)
                : calcMarketBuyBlockPaise(quantity, lastPricePaise);

            // Lock wallet row and verify version (optimistic concurrency)
            const walletRes = await client.query(
              'SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE',
              [req.user.id]
            );
            if (walletRes.rows.length === 0) {
              throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
            }
            const wallet = walletRes.rows[0];
            const avail = BigInt(wallet.available_paise);
            const blocked = BigInt(wallet.blocked_paise);
            if (avail < blockedPaise) {
              throw new AppError(
                400,
                'INSUFFICIENT_FUNDS',
                'Insufficient available funds to place this BUY order'
              );
            }

            const newAvail = avail - blockedPaise;
            const newBlocked = blocked + blockedPaise;

            const updatedWallet = await client.query(
              `UPDATE wallets
               SET available_paise = $1,
                   blocked_paise = $2,
                   version = version + 1,
                   updated_at = NOW()
               WHERE user_id = $3 AND version = $4
               RETURNING available_paise, blocked_paise, version`,
              [newAvail.toString(), newBlocked.toString(), req.user.id, wallet.version]
            );
            if (updatedWallet.rows.length === 0) {
              throw new OptimisticLockError('Wallet version conflict while blocking funds');
            }

            // Insert order first (so ledger_entries can reference order.id)
            const orderRes = await client.query(
              `INSERT INTO orders (
                user_id, symbol, side, order_type, quantity,
                limit_price_paise, blocked_paise, blocked_quantity,
                status, idempotency_key, version
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'OPEN', $8, 1)
              RETURNING *`,
              [
                req.user.id,
                symbol,
                side,
                orderType,
                quantity,
                orderType === 'LIMIT' ? limitPricePaise.toString() : null,
                blockedPaise.toString(),
                rawIdemKey,
              ]
            );
            const order = orderRes.rows[0];

            await client.query(
              `INSERT INTO ledger_entries (
                user_id, order_id, entry_type,
                delta_available_paise, delta_blocked_paise,
                balance_after_available_paise, balance_after_blocked_paise,
                description
              ) VALUES ($1, $2, 'ORDER_BLOCK', $3, $4, $5, $6, $7)`,
              [
                req.user.id,
                order.id,
                (-blockedPaise).toString(),
                blockedPaise.toString(),
                newAvail.toString(),
                newBlocked.toString(),
                `Blocked funds for ${side} ${orderType} ${quantity} ${symbol}`,
              ]
            );

            return { order, replayed: false };
          }

          // SELL order: block held shares (delivery only, no short selling)
          blockedQuantity = quantity;
          const holdingRes = await client.query(
            `SELECT quantity, blocked_quantity, version
             FROM holdings
             WHERE user_id = $1 AND symbol = $2
             FOR UPDATE`,
            [req.user.id, symbol]
          );
          if (holdingRes.rows.length === 0) {
            throw new AppError(400, 'INSUFFICIENT_HOLDINGS', `No holdings available to sell for ${symbol}`);
          }
          const holding = holdingRes.rows[0];
          const availQty = holding.quantity - holding.blocked_quantity;
          if (availQty < quantity) {
            throw new AppError(
              400,
              'INSUFFICIENT_HOLDINGS',
              `Insufficient available shares to sell (${availQty} available, ${quantity} requested)`
            );
          }

          const updatedHolding = await client.query(
            `UPDATE holdings
             SET blocked_quantity = blocked_quantity + $1,
                 version = version + 1,
                 updated_at = NOW()
             WHERE user_id = $2 AND symbol = $3 AND version = $4
             RETURNING quantity, blocked_quantity, version`,
            [quantity, req.user.id, symbol, holding.version]
          );
          if (updatedHolding.rows.length === 0) {
            throw new OptimisticLockError('Holding version conflict while blocking shares');
          }

          const orderRes = await client.query(
            `INSERT INTO orders (
              user_id, symbol, side, order_type, quantity,
              limit_price_paise, blocked_paise, blocked_quantity,
              status, idempotency_key, version
            ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, 'OPEN', $8, 1)
            RETURNING *`,
            [
              req.user.id,
              symbol,
              side,
              orderType,
              quantity,
              orderType === 'LIMIT' ? limitPricePaise.toString() : null,
              blockedQuantity,
              rawIdemKey,
            ]
          );

          return { order: orderRes.rows[0], replayed: false };
        }, pool)
      );

      const formatted = formatOrderRow(outcome.order);

      if (outcome.replayed) {
        res.set('X-Idempotent-Replay', 'true');
        return res.status(200).json({ order: formatted, replayed: true });
      }

      // Notify matching engine & gateway best-effort (Postgres remains source of truth)
      await Promise.all([
        safePublish(
          redisClient,
          CHANNELS.orderEvents,
          { event: 'CREATED', orderId: formatted.id, symbol: formatted.symbol, userId: req.user.id },
          logger
        ),
        safePublish(
          redisClient,
          CHANNELS.ordersUser(req.user.id),
          { event: 'CREATED', order: formatted },
          logger
        ),
      ]);

      return res.status(201).json({ order: formatted, replayed: false });
    })
  );

  router.patch(
    '/:id',
    orderLimiter,
    validateUuidParam('id', uuidParamSchema),
    validateBody(modifyOrderSchema),
    asyncHandler(async (req, res) => {
      const orderId = req.params.id;
      const updates = req.validatedBody;

      const updatedOrder = await withRetryOnConflict(() =>
        withTransaction(async (client) => {
          const orderRes = await client.query(
            'SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE',
            [orderId, req.user.id]
          );
          if (orderRes.rows.length === 0) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
          }
          const order = orderRes.rows[0];
          if (order.status !== 'OPEN') {
            throw new AppError(
              409,
              'ORDER_NOT_OPEN',
              `Cannot modify order in ${order.status} state`
            );
          }

          if (order.order_type === 'MARKET' && updates.limitPricePaise !== undefined) {
            throw new AppError(
              400,
              'INVALID_MODIFICATION',
              'Cannot set limitPricePaise on a MARKET order'
            );
          }

          const newQty = updates.quantity ?? order.quantity;
          const newLimitPaise =
            order.order_type === 'LIMIT'
              ? updates.limitPricePaise ?? BigInt(order.limit_price_paise)
              : null;

          let newBlockedPaise = BigInt(order.blocked_paise);
          let newBlockedQty = order.blocked_quantity;

          if (order.side === 'BUY') {
            const stockRes = await client.query(
              'SELECT last_price_paise FROM stocks WHERE symbol = $1',
              [order.symbol]
            );
            const lastPricePaise = BigInt(stockRes.rows[0].last_price_paise);
            newBlockedPaise =
              order.order_type === 'LIMIT'
                ? calcLimitBuyBlockPaise(newQty, newLimitPaise)
                : calcMarketBuyBlockPaise(newQty, lastPricePaise);

            const oldBlockedPaise = BigInt(order.blocked_paise);
            const diff = newBlockedPaise - oldBlockedPaise; // >0 need more, <0 release back

            if (diff !== 0n) {
              const walletRes = await client.query(
                'SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE',
                [req.user.id]
              );
              const wallet = walletRes.rows[0];
              const avail = BigInt(wallet.available_paise);
              const blocked = BigInt(wallet.blocked_paise);

              if (diff > 0n && avail < diff) {
                throw new AppError(
                  400,
                  'INSUFFICIENT_FUNDS',
                  'Insufficient available funds to increase order size/price'
                );
              }

              const afterAvail = avail - diff;
              const afterBlocked = blocked + diff;

              const wUpd = await client.query(
                `UPDATE wallets
                 SET available_paise = $1,
                     blocked_paise = $2,
                     version = version + 1,
                     updated_at = NOW()
                 WHERE user_id = $3 AND version = $4
                 RETURNING version`,
                [afterAvail.toString(), afterBlocked.toString(), req.user.id, wallet.version]
              );
              if (wUpd.rows.length === 0) {
                throw new OptimisticLockError('Wallet conflict during order modification');
              }

              await client.query(
                `INSERT INTO ledger_entries (
                  user_id, order_id, entry_type,
                  delta_available_paise, delta_blocked_paise,
                  balance_after_available_paise, balance_after_blocked_paise,
                  description
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [
                  req.user.id,
                  order.id,
                  diff > 0n ? 'ORDER_BLOCK' : 'ORDER_RELEASE',
                  (-diff).toString(),
                  diff.toString(),
                  afterAvail.toString(),
                  afterBlocked.toString(),
                  `Adjusted blocked funds for modified order ${order.symbol}`,
                ]
              );
            }
          } else {
            // SELL order: adjust blocked holding shares
            newBlockedQty = newQty;
            const qtyDiff = newQty - order.quantity;
            if (qtyDiff !== 0) {
              const holdingRes = await client.query(
                `SELECT quantity, blocked_quantity, version
                 FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE`,
                [req.user.id, order.symbol]
              );
              const holding = holdingRes.rows[0];
              const availQty = holding.quantity - holding.blocked_quantity;
              if (qtyDiff > 0 && availQty < qtyDiff) {
                throw new AppError(
                  400,
                  'INSUFFICIENT_HOLDINGS',
                  'Insufficient available shares to increase SELL quantity'
                );
              }
              const hUpd = await client.query(
                `UPDATE holdings
                 SET blocked_quantity = blocked_quantity + $1,
                     version = version + 1,
                     updated_at = NOW()
                 WHERE user_id = $2 AND symbol = $3 AND version = $4
                 RETURNING version`,
                [qtyDiff, req.user.id, order.symbol, holding.version]
              );
              if (hUpd.rows.length === 0) {
                throw new OptimisticLockError('Holding conflict during order modification');
              }
            }
          }

          const updRes = await client.query(
            `UPDATE orders
             SET quantity = $1,
                 limit_price_paise = $2,
                 blocked_paise = $3,
                 blocked_quantity = $4,
                 version = version + 1,
                 updated_at = NOW()
             WHERE id = $5 AND version = $6 AND status = 'OPEN'
             RETURNING *`,
            [
              newQty,
              newLimitPaise !== null ? newLimitPaise.toString() : null,
              newBlockedPaise.toString(),
              newBlockedQty,
              order.id,
              order.version,
            ]
          );
          if (updRes.rows.length === 0) {
            throw new OptimisticLockError('Order state changed during modification');
          }
          return updRes.rows[0];
        }, pool)
      );

      const formatted = formatOrderRow(updatedOrder);
      await Promise.all([
        safePublish(
          redisClient,
          CHANNELS.orderEvents,
          { event: 'MODIFIED', orderId: formatted.id, symbol: formatted.symbol, userId: req.user.id },
          logger
        ),
        safePublish(
          redisClient,
          CHANNELS.ordersUser(req.user.id),
          { event: 'MODIFIED', order: formatted },
          logger
        ),
      ]);

      return res.json({ order: formatted });
    })
  );

  router.delete(
    '/:id',
    orderLimiter,
    validateUuidParam('id', uuidParamSchema),
    asyncHandler(async (req, res) => {
      const orderId = req.params.id;

      const cancelledOrder = await withRetryOnConflict(() =>
        withTransaction(async (client) => {
          const orderRes = await client.query(
            'SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE',
            [orderId, req.user.id]
          );
          if (orderRes.rows.length === 0) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
          }
          const order = orderRes.rows[0];
          if (order.status !== 'OPEN') {
            throw new AppError(
              409,
              'ORDER_NOT_OPEN',
              `Cannot cancel order in ${order.status} state`
            );
          }

          if (order.side === 'BUY') {
            const releaseAmount = BigInt(order.blocked_paise);
            if (releaseAmount > 0n) {
              const walletRes = await client.query(
                'SELECT available_paise, blocked_paise, version FROM wallets WHERE user_id = $1 FOR UPDATE',
                [req.user.id]
              );
              const wallet = walletRes.rows[0];
              const afterAvail = BigInt(wallet.available_paise) + releaseAmount;
              const afterBlocked = BigInt(wallet.blocked_paise) - releaseAmount;

              const wUpd = await client.query(
                `UPDATE wallets
                 SET available_paise = $1,
                     blocked_paise = $2,
                     version = version + 1,
                     updated_at = NOW()
                 WHERE user_id = $3 AND version = $4
                 RETURNING version`,
                [afterAvail.toString(), afterBlocked.toString(), req.user.id, wallet.version]
              );
              if (wUpd.rows.length === 0) {
                throw new OptimisticLockError('Wallet conflict during cancel');
              }

              await client.query(
                `INSERT INTO ledger_entries (
                  user_id, order_id, entry_type,
                  delta_available_paise, delta_blocked_paise,
                  balance_after_available_paise, balance_after_blocked_paise,
                  description
                ) VALUES ($1, $2, 'ORDER_CANCEL_RELEASE', $3, $4, $5, $6, $7)`,
                [
                  req.user.id,
                  order.id,
                  releaseAmount.toString(),
                  (-releaseAmount).toString(),
                  afterAvail.toString(),
                  afterBlocked.toString(),
                  `Released blocked funds on cancel of ${order.quantity} ${order.symbol}`,
                ]
              );
            }
          } else if (order.blocked_quantity > 0) {
            const holdingRes = await client.query(
              `SELECT version FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE`,
              [req.user.id, order.symbol]
            );
            if (holdingRes.rows.length > 0) {
              const hUpd = await client.query(
                `UPDATE holdings
                 SET blocked_quantity = blocked_quantity - $1,
                     version = version + 1,
                     updated_at = NOW()
                 WHERE user_id = $2 AND symbol = $3 AND version = $4
                 RETURNING version`,
                [order.blocked_quantity, req.user.id, order.symbol, holdingRes.rows[0].version]
              );
              if (hUpd.rows.length === 0) {
                throw new OptimisticLockError('Holding conflict during cancel');
              }
            }
          }

          const updRes = await client.query(
            `UPDATE orders
             SET status = 'CANCELLED',
                 blocked_paise = 0,
                 blocked_quantity = 0,
                 version = version + 1,
                 updated_at = NOW()
             WHERE id = $1 AND version = $2 AND status = 'OPEN'
             RETURNING *`,
            [order.id, order.version]
          );
          if (updRes.rows.length === 0) {
            throw new OptimisticLockError('Order state changed during cancel');
          }
          return updRes.rows[0];
        }, pool)
      );

      const formatted = formatOrderRow(cancelledOrder);
      await Promise.all([
        safePublish(
          redisClient,
          CHANNELS.orderEvents,
          { event: 'CANCELLED', orderId: formatted.id, symbol: formatted.symbol, userId: req.user.id },
          logger
        ),
        safePublish(
          redisClient,
          CHANNELS.ordersUser(req.user.id),
          { event: 'CANCELLED', order: formatted },
          logger
        ),
      ]);

      return res.json({ order: formatted });
    })
  );

  return router;
}
