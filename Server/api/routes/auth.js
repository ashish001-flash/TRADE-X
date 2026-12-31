import { Router } from 'express';
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  hashPassword,
  signAuthToken,
  verifyPassword,
} from '../../shared/auth.js';
import { withTransaction } from '../../shared/db.js';
import { INITIAL_WALLET_PAISE, paiseToJson } from '../../shared/money.js';
import { loginSchema, registerSchema } from '../../shared/validation.js';
import { AppError, asyncHandler, validateBody } from '../middleware/errors.js';

function formatWalletRow(row) {
  const available = BigInt(row.available_paise);
  const blocked = BigInt(row.blocked_paise);
  return {
    availablePaise: paiseToJson(available),
    blockedPaise: paiseToJson(blocked),
    totalPaise: paiseToJson(available + blocked),
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export function createAuthRouter({ pool, config, requireAuth, authLimiter }) {
  const router = Router();
  const cookieOptions = getAuthCookieOptions(config.NODE_ENV);

  router.post(
    '/register',
    authLimiter,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const { fullName, email, password } = req.validatedBody;
      const passwordHash = await hashPassword(password);

      const { user, wallet } = await withTransaction(async (client) => {
        const existing = await client.query(
          'SELECT id FROM users WHERE email = $1',
          [email]
        );
        if (existing.rows.length > 0) {
          throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
        }

        const userResult = await client.query(
          `INSERT INTO users (email, full_name, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id, email, full_name, created_at`,
          [email, fullName, passwordHash]
        );
        const createdUser = userResult.rows[0];

        const walletResult = await client.query(
          `INSERT INTO wallets (user_id, available_paise, blocked_paise, version)
           VALUES ($1, $2, 0, 1)
           RETURNING user_id, available_paise, blocked_paise, version, updated_at`,
          [createdUser.id, INITIAL_WALLET_PAISE.toString()]
        );
        const createdWallet = walletResult.rows[0];

        await client.query(
          `INSERT INTO ledger_entries (
            user_id, order_id, entry_type,
            delta_available_paise, delta_blocked_paise,
            balance_after_available_paise, balance_after_blocked_paise,
            description
          ) VALUES ($1, NULL, 'INITIAL_CREDIT', $2, 0, $2, 0, $3)`,
          [
            createdUser.id,
            INITIAL_WALLET_PAISE.toString(),
            'Initial virtual paper-trading wallet credit (₹1,00,000.00)',
          ]
        );

        // Default starter watchlist in the same signup transaction
        await client.query(
          `INSERT INTO watchlists (user_id, name)
           VALUES ($1, 'Watchlist 1')`,
          [createdUser.id]
        );

        return { user: createdUser, wallet: createdWallet };
      }, pool);

      const token = signAuthToken(
        { sub: user.id, email: user.email },
        config.JWT_SECRET
      );
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions);

      return res.status(201).json({
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          createdAt: user.created_at,
        },
        wallet: formatWalletRow(wallet),
      });
    })
  );

  router.post(
    '/login',
    authLimiter,
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const { email, password } = req.validatedBody;

      const userResult = await pool.query(
        `SELECT u.id, u.email, u.full_name, u.password_hash, u.created_at,
                w.available_paise, w.blocked_paise, w.version, w.updated_at AS wallet_updated_at
         FROM users u
         JOIN wallets w ON w.user_id = u.id
         WHERE u.email = $1`,
        [email]
      );

      if (userResult.rows.length === 0) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const row = userResult.rows[0];
      const matches = await verifyPassword(password, row.password_hash);
      if (!matches) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const token = signAuthToken(
        { sub: row.id, email: row.email },
        config.JWT_SECRET
      );
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions);

      return res.json({
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          createdAt: row.created_at,
        },
        wallet: formatWalletRow({
          available_paise: row.available_paise,
          blocked_paise: row.blocked_paise,
          version: row.version,
          updated_at: row.wallet_updated_at,
        }),
      });
    })
  );

  router.post('/logout', (_req, res) => {
    res.clearCookie(AUTH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      path: '/',
    });
    return res.json({ ok: true });
  });

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await pool.query(
        `SELECT u.id, u.email, u.full_name, u.created_at,
                w.available_paise, w.blocked_paise, w.version, w.updated_at AS wallet_updated_at
         FROM users u
         JOIN wallets w ON w.user_id = u.id
         WHERE u.id = $1`,
        [req.user.id]
      );

      if (result.rows.length === 0) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
      }

      const row = result.rows[0];
      return res.json({
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          createdAt: row.created_at,
        },
        wallet: formatWalletRow({
          available_paise: row.available_paise,
          blocked_paise: row.blocked_paise,
          version: row.version,
          updated_at: row.wallet_updated_at,
        }),
      });
    })
  );

  return router;
}
