import { Router } from 'express';
import { paiseToJson } from '../../shared/money.js';
import {
  symbolSchema,
  uuidParamSchema,
  watchlistItemSchema,
  watchlistNameSchema,
} from '../../shared/validation.js';
import {
  AppError,
  asyncHandler,
  validateBody,
  validateUuidParam,
} from '../middleware/errors.js';

export function createWatchlistsRouter({ pool, requireAuth }) {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const wlResult = await pool.query(
        `SELECT id, name, created_at
         FROM watchlists
         WHERE user_id = $1
         ORDER BY created_at ASC`,
        [req.user.id]
      );

      const itemsResult = await pool.query(
        `SELECT wi.watchlist_id, wi.symbol, wi.sort_order, wi.added_at,
                s.name, s.exchange, s.sector, s.last_price_paise, s.prev_close_paise,
                s.day_open_paise, s.day_high_paise, s.day_low_paise, s.day_volume
         FROM watchlist_items wi
         JOIN watchlists w ON w.id = wi.watchlist_id
         JOIN stocks s ON s.symbol = wi.symbol
         WHERE w.user_id = $1
         ORDER BY wi.sort_order ASC, wi.added_at ASC`,
        [req.user.id]
      );

      const itemsByWatchlist = new Map();
      for (const row of itemsResult.rows) {
        if (!itemsByWatchlist.has(row.watchlist_id)) {
          itemsByWatchlist.set(row.watchlist_id, []);
        }
        itemsByWatchlist.get(row.watchlist_id).push({
          symbol: row.symbol,
          name: row.name,
          exchange: row.exchange,
          sector: row.sector,
          sortOrder: row.sort_order,
          lastPricePaise: paiseToJson(row.last_price_paise),
          prevClosePaise: paiseToJson(row.prev_close_paise),
          dayOpenPaise: paiseToJson(row.day_open_paise),
          dayHighPaise: paiseToJson(row.day_high_paise),
          dayLowPaise: paiseToJson(row.day_low_paise),
          dayVolume: String(row.day_volume),
        });
      }

      return res.json({
        watchlists: wlResult.rows.map((w) => ({
          id: w.id,
          name: w.name,
          createdAt: w.created_at,
          items: itemsByWatchlist.get(w.id) || [],
        })),
      });
    })
  );

  router.post(
    '/',
    validateBody(watchlistNameSchema),
    asyncHandler(async (req, res) => {
      const { name } = req.validatedBody;
      const exists = await pool.query(
        'SELECT id FROM watchlists WHERE user_id = $1 AND name = $2',
        [req.user.id, name]
      );
      if (exists.rows.length > 0) {
        throw new AppError(409, 'WATCHLIST_EXISTS', 'A watchlist with that name already exists');
      }

      const result = await pool.query(
        `INSERT INTO watchlists (user_id, name)
         VALUES ($1, $2)
         RETURNING id, name, created_at`,
        [req.user.id, name]
      );
      const w = result.rows[0];
      return res.status(201).json({
        watchlist: { id: w.id, name: w.name, createdAt: w.created_at, items: [] },
      });
    })
  );

  router.patch(
    '/:id',
    validateUuidParam('id', uuidParamSchema),
    validateBody(watchlistNameSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const { name } = req.validatedBody;

      const result = await pool.query(
        `UPDATE watchlists
         SET name = $1
         WHERE id = $2 AND user_id = $3
         RETURNING id, name, created_at`,
        [name, id, req.user.id]
      );
      if (result.rows.length === 0) {
        throw new AppError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist not found');
      }
      const w = result.rows[0];
      return res.json({
        watchlist: { id: w.id, name: w.name, createdAt: w.created_at },
      });
    })
  );

  router.delete(
    '/:id',
    validateUuidParam('id', uuidParamSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const result = await pool.query(
        'DELETE FROM watchlists WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, req.user.id]
      );
      if (result.rows.length === 0) {
        throw new AppError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist not found');
      }
      return res.json({ ok: true, id });
    })
  );

  router.post(
    '/:id/items',
    validateUuidParam('id', uuidParamSchema),
    validateBody(watchlistItemSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const { symbol } = req.validatedBody;

      const wlCheck = await pool.query(
        'SELECT id FROM watchlists WHERE id = $1 AND user_id = $2',
        [id, req.user.id]
      );
      if (wlCheck.rows.length === 0) {
        throw new AppError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist not found');
      }

      const stockResult = await pool.query(
        `SELECT symbol, name, exchange, sector, last_price_paise, prev_close_paise,
                day_open_paise, day_high_paise, day_low_paise, day_volume
         FROM stocks WHERE symbol = $1`,
        [symbol]
      );
      if (stockResult.rows.length === 0) {
        throw new AppError(404, 'STOCK_NOT_FOUND', `Stock ${symbol} not found`);
      }

      const orderRes = await pool.query(
        'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM watchlist_items WHERE watchlist_id = $1',
        [id]
      );
      const nextOrder = orderRes.rows[0].next_order;

      await pool.query(
        `INSERT INTO watchlist_items (watchlist_id, symbol, sort_order)
         VALUES ($1, $2, $3)
         ON CONFLICT (watchlist_id, symbol) DO NOTHING`,
        [id, symbol, nextOrder]
      );

      const s = stockResult.rows[0];
      return res.status(201).json({
        item: {
          symbol: s.symbol,
          name: s.name,
          exchange: s.exchange,
          sector: s.sector,
          sortOrder: nextOrder,
          lastPricePaise: paiseToJson(s.last_price_paise),
          prevClosePaise: paiseToJson(s.prev_close_paise),
          dayOpenPaise: paiseToJson(s.day_open_paise),
          dayHighPaise: paiseToJson(s.day_high_paise),
          dayLowPaise: paiseToJson(s.day_low_paise),
          dayVolume: String(s.day_volume),
        },
      });
    })
  );

  router.delete(
    '/:id/items/:symbol',
    validateUuidParam('id', uuidParamSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const parsed = symbolSchema.safeParse(req.params.symbol);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_SYMBOL', 'Invalid stock symbol');
      }

      const wlCheck = await pool.query(
        'SELECT id FROM watchlists WHERE id = $1 AND user_id = $2',
        [id, req.user.id]
      );
      if (wlCheck.rows.length === 0) {
        throw new AppError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist not found');
      }

      await pool.query(
        'DELETE FROM watchlist_items WHERE watchlist_id = $1 AND symbol = $2',
        [id, parsed.data]
      );

      return res.json({ ok: true, watchlistId: id, symbol: parsed.data });
    })
  );

  return router;
}
