import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_COOKIE_NAME, signAuthToken } from '../../shared/auth.js';
import { createGatewayServer } from '../server.js';

function createFakeRedisSubscriber() {
  const handlers = new Map();
  return {
    async subscribe(channel, handler) {
      handlers.set(channel, handler);
    },
    async unsubscribe(channel) {
      handlers.delete(channel);
    },
    emit(channel, payload) {
      const handler = handlers.get(channel);
      if (handler) handler(JSON.stringify(payload));
    },
    has(channel) {
      return handlers.has(channel);
    },
  };
}

function connectWs(url, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const queue = [];
    const waiters = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (waiters.length > 0) {
        waiters.shift()(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.nextMsg = () => {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      return new Promise((res) => waiters.push(res));
    };
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) => {
      reject(new Error(`HTTP_${res.statusCode}`));
    });
    ws.once('error', reject);
  });
}

const CONFIG = {
  JWT_SECRET: 'gateway-test-secret-must-be-long-1234',
  CLIENT_URL: 'http://localhost:5173',
  WS_HEARTBEAT_INTERVAL_MS: 30_000,
  WS_MAX_BUFFERED_BYTES: 65536,
  WS_MAX_SYMBOLS_PER_CLIENT: 10,
  ALLOW_LOADTEST_ORIGIN: false,
};

describe('WebSocket Gateway', () => {
  let sub;
  let gw;
  let wsUrl;

  beforeEach(async () => {
    sub = createFakeRedisSubscriber();
    gw = createGatewayServer({
      config: CONFIG,
      subscriber: sub,
      logger: { info() {}, warn() {}, error() {}, debug() {} },
    });
    await new Promise((resolve) => gw.server.listen(0, '127.0.0.1', resolve));
    const { port } = gw.server.address();
    wsUrl = `ws://127.0.0.1:${port}/ws`;
  });

  afterEach(async () => {
    await gw.close();
  });

  it('rejects disallowed Origin and missing JWT cookie', async () => {
    const token = signAuthToken({ sub: 'u1', email: 'u1@example.com' }, CONFIG.JWT_SECRET);

    await expect(
      connectWs(wsUrl, {
        Origin: 'https://attacker.example',
        Cookie: `${AUTH_COOKIE_NAME}=${token}`,
      })
    ).rejects.toThrow('HTTP_403');

    await expect(
      connectWs(wsUrl, { Origin: CONFIG.CLIENT_URL })
    ).rejects.toThrow('HTTP_401');
  });

  it('isolates ticks by subscribed symbol and order updates by user account', async () => {
    const tok1 = signAuthToken({ sub: 'user-a', email: 'a@example.com' }, CONFIG.JWT_SECRET);
    const tok2 = signAuthToken({ sub: 'user-b', email: 'b@example.com' }, CONFIG.JWT_SECRET);

    const ws1 = await connectWs(wsUrl, {
      Origin: CONFIG.CLIENT_URL,
      Cookie: `${AUTH_COOKIE_NAME}=${tok1}`,
    });
    const ws2 = await connectWs(wsUrl, {
      Origin: CONFIG.CLIENT_URL,
      Cookie: `${AUTH_COOKIE_NAME}=${tok2}`,
    });

    expect((await ws1.nextMsg()).type).toBe('connected');
    expect((await ws2.nextMsg()).type).toBe('connected');

    ws1.send(JSON.stringify({ type: 'subscribe', symbols: ['RELIANCE'] }));
    expect((await ws1.nextMsg()).type).toBe('subscribed');

    ws2.send(JSON.stringify({ type: 'subscribe', symbols: ['TCS'] }));
    expect((await ws2.nextMsg()).type).toBe('subscribed');

    const ws1Received = [];
    const ws2Received = [];
    ws1.on('message', (d) => ws1Received.push(JSON.parse(d.toString())));
    ws2.on('message', (d) => ws2Received.push(JSON.parse(d.toString())));

    sub.emit('ticks:RELIANCE', { symbol: 'RELIANCE', pricePaise: '295000', publishedAt: Date.now() });
    sub.emit('ticks:TCS', { symbol: 'TCS', pricePaise: '395000', publishedAt: Date.now() });
    sub.emit('orders:user:user-a', {
      event: 'EXECUTED',
      order: { id: 'ord-1', userId: 'user-a', symbol: 'RELIANCE', status: 'EXECUTED' },
    });

    await new Promise((r) => setTimeout(r, 80));

    expect(ws1Received.map((m) => m.type === 'tick' ? m.symbol : m.order?.id)).toEqual(['RELIANCE', 'ord-1']);
    expect(ws2Received.map((m) => m.type === 'tick' ? m.symbol : m.order?.id)).toEqual(['TCS']);

    ws1.close();
    ws2.close();
  });

  it('drops stale ticks for slow clients exceeding bufferedAmount threshold', async () => {
    const tok = signAuthToken({ sub: 'slow-u', email: 's@example.com' }, CONFIG.JWT_SECRET);
    const ws = await connectWs(wsUrl, {
      Origin: CONFIG.CLIENT_URL,
      Cookie: `${AUTH_COOKIE_NAME}=${tok}`,
    });
    expect((await ws.nextMsg()).type).toBe('connected');
    ws.send(JSON.stringify({ type: 'subscribe', symbols: ['INFY'] }));
    expect((await ws.nextMsg()).type).toBe('subscribed');

    // Simulate a congested socket in gateway.wss.clients
    const [serverSocket] = gw.wss.clients;
    Object.defineProperty(serverSocket, 'bufferedAmount', {
      get: () => CONFIG.WS_MAX_BUFFERED_BYTES + 1024,
      configurable: true,
    });

    gw.onTickMessage(JSON.stringify({ symbol: 'INFY', pricePaise: '150000', publishedAt: Date.now() }));
    expect(gw.stats.droppedTicks).toBe(1);
    ws.close();
  });
});
