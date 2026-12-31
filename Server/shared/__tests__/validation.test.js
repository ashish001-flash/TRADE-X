import { describe, it, expect } from 'vitest';
import {
  registerSchema,
  createOrderSchema,
  modifyOrderSchema,
  wsClientMessageSchema,
  candleQuerySchema,
} from '../validation.js';

describe('zod validation schemas', () => {
  it('normalizes email and validates password length on register', () => {
    const ok = registerSchema.parse({
      fullName: 'Aarav Shah',
      email: '  AARAV@Example.com ',
      password: 'strongPassword123',
    });
    expect(ok.email).toBe('aarav@example.com');
    expect(() => registerSchema.parse({ fullName: 'A', email: 'bad', password: '123' })).toThrow();
  });

  it('enforces LIMIT/MARKET price consistency on order creation', () => {
    const limitOrder = createOrderSchema.parse({
      symbol: 'reliance',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 5,
      limitPricePaise: '250000',
    });
    expect(limitOrder.symbol).toBe('RELIANCE');
    expect(limitOrder.limitPricePaise).toBe(250000n);

    expect(() =>
      createOrderSchema.parse({ symbol: 'TCS', side: 'BUY', orderType: 'LIMIT', quantity: 1 })
    ).toThrow();
    expect(() =>
      createOrderSchema.parse({
        symbol: 'TCS',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: 1,
        limitPricePaise: 10000,
      })
    ).toThrow();
    expect(() =>
      createOrderSchema.parse({
        symbol: 'TCS',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 1,
        limitPricePaise: 100.5,
      })
    ).toThrow();
  });

  it('requires at least one mutable field on order modify', () => {
    expect(() => modifyOrderSchema.parse({})).toThrow();
    expect(modifyOrderSchema.parse({ quantity: 3 }).quantity).toBe(3);
  });

  it('validates WS client messages and normalizes symbols', () => {
    const msg = wsClientMessageSchema.parse({ type: 'subscribe', symbols: ['infy', 'm&m', 'bajaj-auto'] });
    expect(msg.symbols).toEqual(['INFY', 'M&M', 'BAJAJ-AUTO']);
    expect(() => wsClientMessageSchema.parse({ type: 'subscribe', symbols: [] })).toThrow();
    expect(() => wsClientMessageSchema.parse({ type: 'hack' })).toThrow();
  });

  it('validates candle timeframe parameter', () => {
    expect(candleQuerySchema.parse({ timeframe: '5m' }).timeframe).toBe('5m');
    expect(() => candleQuerySchema.parse({ timeframe: '15m' })).toThrow();
  });
});
