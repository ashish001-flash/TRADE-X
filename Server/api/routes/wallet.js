import { Router } from 'express';
import { paiseToJson } from '../../shared/money.js';
import { paginationQuerySchema } from '../../shared/validation.js';
import { AppError, asyncHandler, validateQuery } from '../middleware/errors.js';

export function createWalletRouter({ pool, requireAuth }) {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const result = await pool.query(
        `SELECT user_id, available_paise, blocked_paise, version, updated_at
         FROM wallets
         WHERE user_id = $1`,
        [req.user.id]
      );

      if (result.rows.length === 0) {
        throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
      }

      const row = result.rows[0];
      const available = BigInt(row.available_paise);
      const blocked = BigInt(row.blocked_paise);

      return res.json({
        availablePaise: paiseToJson(available),
        blockedPaise: paiseToJson(blocked),
        totalPaise: paiseToJson(available + blocked),
        version: row.version,
        updatedAt: row.updated_at,
      });
    })
  );

  router.get(
    '/ledger',
    validateQuery(paginationQuerySchema),
    asyncHandler(async (req, res) => {
      const { limit, offset } = req.validatedQuery;

      const [entriesResult, countResult] = await Promise.all([
        pool.query(
          `SELECT id, order_id, entry_type,
                  delta_available_paise, delta_blocked_paise,
                  balance_after_available_paise, balance_after_blocked_paise,
                  description, created_at
           FROM ledger_entries
           WHERE user_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT $2 OFFSET $3`,
          [req.user.id, limit, offset]
        ),
        pool.query(
          'SELECT COUNT(*)::int AS total FROM ledger_entries WHERE user_id = $1',
          [req.user.id]
        ),
      ]);

      return res.json({
        entries: entriesResult.rows.map((r) => ({
          id: r.id,
          orderId: r.order_id,
          entryType: r.entry_type,
          deltaAvailablePaise: paiseToJson(r.delta_available_paise),
          deltaBlockedPaise: paiseToJson(r.delta_blocked_paise),
          balanceAfterAvailablePaise: paiseToJson(r.balance_after_available_paise),
          balanceAfterBlockedPaise: paiseToJson(r.balance_after_blocked_paise),
          description: r.description,
          createdAt: r.created_at,
        })),
        pagination: {
          limit,
          offset,
          total: countResult.rows[0]?.total ?? 0,
        },
      });
    })
  );

  return router;
}
