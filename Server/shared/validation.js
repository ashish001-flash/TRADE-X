import { z } from 'zod';

const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Za-z0-9&-]+$/, 'Invalid symbol format')
  .transform((s) => s.toUpperCase());

const positivePaiseStringOrInt = z
  .union([
    z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    z.string().regex(/^\d+$/, 'Price must be an integer in paise'),
  ])
  .transform((v) => BigInt(v))
  .refine((v) => v > 0n, 'Price must be greater than zero');

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  email: z.string().trim().email('Valid email is required').max(255).transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(255).transform((e) => e.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(128),
});

export const stockSearchQuerySchema = z.object({
  q: z.string().trim().max(50).optional().default(''),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export const candleQuerySchema = z.object({
  timeframe: z.enum(['1m', '5m', '1d']).default('1m'),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});

export const watchlistNameSchema = z.object({
  name: z.string().trim().min(1, 'Watchlist name is required').max(40),
});

export const watchlistItemSchema = z.object({
  symbol: symbolSchema,
});

export const createOrderSchema = z
  .object({
    symbol: symbolSchema,
    side: z.enum(['BUY', 'SELL']),
    orderType: z.enum(['MARKET', 'LIMIT']),
    quantity: z.number().int().positive().max(1_000_000),
    limitPricePaise: positivePaiseStringOrInt.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.orderType === 'LIMIT' && data.limitPricePaise === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['limitPricePaise'],
        message: 'limitPricePaise is required for LIMIT orders',
      });
    }
    if (data.orderType === 'MARKET' && data.limitPricePaise !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['limitPricePaise'],
        message: 'limitPricePaise must be omitted for MARKET orders',
      });
    }
  });

export const modifyOrderSchema = z
  .object({
    quantity: z.number().int().positive().max(1_000_000).optional(),
    limitPricePaise: positivePaiseStringOrInt.optional(),
  })
  .refine((d) => d.quantity !== undefined || d.limitPricePaise !== undefined, {
    message: 'At least one of quantity or limitPricePaise must be provided',
  });

export const ordersQuerySchema = z.object({
  status: z.enum(['OPEN', 'EXECUTED', 'CANCELLED', 'REJECTED']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const uuidParamSchema = z.string().uuid('Invalid identifier');

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('subscribe'),
    symbols: z.array(symbolSchema).min(1).max(50),
  }),
  z.object({
    type: z.literal('unsubscribe'),
    symbols: z.array(symbolSchema).min(1).max(50),
  }),
  z.object({
    type: z.literal('ping'),
  }),
]);

export { symbolSchema };
