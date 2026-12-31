import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { AUTH_COOKIE_NAME, parseCookieHeader, verifyAuthToken } from '../shared/auth.js';
import { CHANNELS } from '../shared/channels.js';
import { wsClientMessageSchema } from '../shared/validation.js';

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Stateless WebSocket gateway:
 * - Authenticates httpOnly JWT cookie on upgrade
 * - Checks Origin header against CLIENT_URL
 * - Ref-counts Redis subscriptions for ticks:<SYMBOL> and orders:user:<USER_ID>
 * - Drops stale ticks when socket.bufferedAmount exceeds maxBufferedBytes
 */
export function createGatewayServer({ config, subscriber, logger }) {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'gateway',
          connections: wss.clients.size,
          subscribedSymbols: symbolSockets.size,
          droppedTicks: stats.droppedTicks,
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  // symbol -> Set<WebSocket>
  const symbolSockets = new Map();
  // userId -> Set<WebSocket>
  const userSockets = new Map();
  const stats = { droppedTicks: 0, ticksSent: 0, orderUpdatesSent: 0 };

  async function subscribeChannel(channel, handler) {
    if (!subscriber) return;
    await subscriber.subscribe(channel, handler);
  }

  async function unsubscribeChannel(channel) {
    if (!subscriber) return;
    try {
      await subscriber.unsubscribe(channel);
    } catch (err) {
      if (logger) logger.warn('Redis unsubscribe failed', { channel, err });
    }
  }

  function onTickMessage(rawMessage) {
    let tick;
    try {
      tick = JSON.parse(rawMessage);
    } catch {
      return;
    }
    const sockets = symbolSockets.get(tick.symbol);
    if (!sockets || sockets.size === 0) return;

    const encoded = JSON.stringify({ type: 'tick', ...tick });
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      // Drop stale tick for slow clients to prevent unbounded memory growth
      if (ws.bufferedAmount > config.WS_MAX_BUFFERED_BYTES) {
        stats.droppedTicks += 1;
        continue;
      }
      ws.send(encoded);
      stats.ticksSent += 1;
    }
  }

  function onOrderMessage(rawMessage) {
    let payload;
    try {
      payload = JSON.parse(rawMessage);
    } catch {
      return;
    }
    const userId = payload?.order?.userId;
    if (!userId) return;
    const sockets = userSockets.get(userId);
    if (!sockets || sockets.size === 0) return;

    const encoded = JSON.stringify({
      type: 'order_update',
      event: payload.event,
      order: payload.order,
    });
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      ws.send(encoded);
      stats.orderUpdatesSent += 1;
    }
  }

  async function addSymbolSub(ws, symbol) {
    if (ws.subscribedSymbols.has(symbol)) return;
    if (ws.subscribedSymbols.size >= config.WS_MAX_SYMBOLS_PER_CLIENT) {
      sendJson(ws, {
        type: 'error',
        code: 'MAX_SYMBOLS_EXCEEDED',
        message: `Maximum ${config.WS_MAX_SYMBOLS_PER_CLIENT} subscribed symbols per connection`,
      });
      return;
    }
    ws.subscribedSymbols.add(symbol);
    let set = symbolSockets.get(symbol);
    if (!set) {
      set = new Set();
      symbolSockets.set(symbol, set);
      await subscribeChannel(CHANNELS.ticksSymbol(symbol), onTickMessage);
    }
    set.add(ws);
  }

  async function removeSymbolSub(ws, symbol) {
    if (!ws.subscribedSymbols.delete(symbol)) return;
    const set = symbolSockets.get(symbol);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      symbolSockets.delete(symbol);
      await unsubscribeChannel(CHANNELS.ticksSymbol(symbol));
    }
  }

  async function addUserSocket(ws) {
    let set = userSockets.get(ws.userId);
    if (!set) {
      set = new Set();
      userSockets.set(ws.userId, set);
      await subscribeChannel(CHANNELS.ordersUser(ws.userId), onOrderMessage);
    }
    set.add(ws);
  }

  async function removeUserSocket(ws) {
    const set = userSockets.get(ws.userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      userSockets.delete(ws.userId);
      await unsubscribeChannel(CHANNELS.ordersUser(ws.userId));
    }
  }

  function rejectUpgrade(socket, statusCode, message) {
    socket.write(`HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }

    const origin = req.headers.origin;
    const originAllowed =
      origin === config.CLIENT_URL ||
      (!origin && config.ALLOW_LOADTEST_ORIGIN);
    if (!originAllowed) {
      rejectUpgrade(socket, 403, 'Forbidden Origin');
      return;
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[AUTH_COOKIE_NAME];
    if (!token) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    let decoded;
    try {
      decoded = verifyAuthToken(token, config.JWT_SECRET);
      if (!decoded?.sub) throw new Error('Missing sub');
    } catch {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.userId = decoded.sub;
      ws.isAlive = true;
      ws.subscribedSymbols = new Set();
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (ws) => {
    await addUserSocket(ws);
    sendJson(ws, {
      type: 'connected',
      userId: ws.userId,
      serverTime: Date.now(),
    });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (raw) => {
      let parsedJson;
      try {
        parsedJson = JSON.parse(raw.toString());
      } catch {
        sendJson(ws, { type: 'error', code: 'INVALID_JSON', message: 'Message must be valid JSON' });
        return;
      }

      const validated = wsClientMessageSchema.safeParse(parsedJson);
      if (!validated.success) {
        sendJson(ws, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: validated.error.issues[0]?.message || 'Invalid WebSocket message',
        });
        return;
      }

      const msg = validated.data;
      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'subscribe') {
        for (const sym of msg.symbols) {
          await addSymbolSub(ws, sym);
        }
        sendJson(ws, {
          type: 'subscribed',
          symbols: Array.from(ws.subscribedSymbols),
        });
        return;
      }

      if (msg.type === 'unsubscribe') {
        for (const sym of msg.symbols) {
          await removeSymbolSub(ws, sym);
        }
        sendJson(ws, {
          type: 'subscribed',
          symbols: Array.from(ws.subscribedSymbols),
        });
      }
    });

    ws.on('close', async () => {
      for (const sym of Array.from(ws.subscribedSymbols)) {
        await removeSymbolSub(ws, sym);
      }
      await removeUserSocket(ws);
    });

    ws.on('error', (err) => {
      if (logger) logger.warn('WebSocket error', { userId: ws.userId, err });
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, config.WS_HEARTBEAT_INTERVAL_MS);

  heartbeat.unref?.();

  function close() {
    clearInterval(heartbeat);
    return new Promise((resolve) => {
      for (const ws of wss.clients) {
        ws.close(1001, 'Server shutting down');
      }
      wss.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return {
    server,
    wss,
    stats,
    onTickMessage,
    onOrderMessage,
    close,
  };
}
