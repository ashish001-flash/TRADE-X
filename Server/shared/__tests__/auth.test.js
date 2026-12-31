import { describe, it, expect } from 'vitest';
import {
  parseCookieHeader,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  AUTH_COOKIE_NAME,
} from '../auth.js';

describe('auth helpers', () => {
  it('parses RFC cookie headers safely', () => {
    const cookies = parseCookieHeader(`foo=bar; ${AUTH_COOKIE_NAME}=abc%20123; empty=`);
    expect(cookies.foo).toBe('bar');
    expect(cookies[AUTH_COOKIE_NAME]).toBe('abc 123');
    expect(cookies.empty).toBe('');
    expect(parseCookieHeader('')).toEqual({});
  });

  it('hashes and verifies passwords with bcrypt', async () => {
    const hash = await hashPassword('secretPass123!');
    expect(hash).not.toBe('secretPass123!');
    expect(await verifyPassword('secretPass123!', hash)).toBe(true);
    expect(await verifyPassword('wrongPass', hash)).toBe(false);
  });

  it('signs and verifies JWT payloads', () => {
    const secret = 'test-secret-must-be-long-enough-1234';
    const token = signAuthToken({ sub: 'user-1', email: 'a@b.com' }, secret);
    const decoded = verifyAuthToken(token, secret);
    expect(decoded.sub).toBe('user-1');
    expect(() => verifyAuthToken(token, 'wrong-secret-0000000000000')).toThrow();
  });
});
