const MIN_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15_000;
const FLUSH_INTERVAL_MS = 100;

/**
 * Native WebSocket client with:
 * - Exponential backoff + jitter reconnection
 * - Automatic resubscribe on reconnect + REST resync hook
 * - Batched tick flushing before dispatching to Redux
 */
export class TradeXWsClient {
  constructor({ onStatus, onTicksBatch, onOrderUpdate, onReconnect }) {
    this.onStatus = onStatus;
    this.onTicksBatch = onTicksBatch;
    this.onOrderUpdate = onOrderUpdate;
    this.onReconnect = onReconnect;

    this.ws = null;
    this.shouldReconnect = false;
    this.hasConnectedOnce = false;
    this.attempt = 0;
    this.reconnectTimer = null;
    this.flushTimer = null;
    this.rafId = null;

    this.subscribedSymbols = new Set();
    this.pendingTicks = new Map();
  }

  getWsUrl() {
    if (import.meta.env.VITE_WS_URL) {
      return import.meta.env.VITE_WS_URL;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  connect() {
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.startFlushLoop();
    this.openSocket();
  }

  disconnect() {
    this.shouldReconnect = false;
    this.clearReconnectTimer();
    this.stopFlushLoop();
    this.pendingTicks.clear();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onclose = null;
      sock.onerror = null;
      sock.onmessage = null;
      sock.close();
    }
    this.onStatus?.('disconnected');
  }

  openSocket() {
    if (!this.shouldReconnect) return;
    this.onStatus?.(this.attempt === 0 ? 'connecting' : 'reconnecting');

    let ws;
    try {
      ws = new WebSocket(this.getWsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      const isReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.attempt = 0;
      this.onStatus?.('connected');

      // Resubscribe to all active symbols
      if (this.subscribedSymbols.size > 0) {
        this.send({ type: 'subscribe', symbols: Array.from(this.subscribedSymbols) });
      }
      if (isReconnect) {
        this.onReconnect?.();
      }
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'tick' && msg.symbol) {
        // Keep latest tick per symbol within the batch window
        this.pendingTicks.set(msg.symbol, msg);
        return;
      }
      if (msg.type === 'order_update' && msg.order) {
        this.onOrderUpdate?.(msg);
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.onStatus?.('disconnected');
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose handles retry
    };
  }

  scheduleReconnect() {
    this.clearReconnectTimer();
    const exp = Math.min(MIN_BACKOFF_MS * 2 ** this.attempt, MAX_BACKOFF_MS);
    const jitter = Math.floor(Math.random() * 400);
    const delay = exp + jitter;
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.openSocket();
    }, delay);
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  startFlushLoop() {
    if (this.flushTimer) return;
    const flush = () => {
      if (this.pendingTicks.size === 0) return;
      const batch = Array.from(this.pendingTicks.values());
      this.pendingTicks.clear();
      this.onTicksBatch?.(batch);
    };

    this.flushTimer = setInterval(() => {
      if (typeof window.requestAnimationFrame === 'function') {
        if (this.rafId !== null) return;
        this.rafId = window.requestAnimationFrame(() => {
          this.rafId = null;
          flush();
        });
      } else {
        flush();
      }
    }, FLUSH_INTERVAL_MS);
  }

  stopFlushLoop() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.rafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setSubscriptions(symbols) {
    const next = new Set(symbols.map((s) => s.toUpperCase()));
    const toAdd = [];
    const toRemove = [];

    for (const s of next) {
      if (!this.subscribedSymbols.has(s)) toAdd.push(s);
    }
    for (const s of this.subscribedSymbols) {
      if (!next.has(s)) toRemove.push(s);
    }

    this.subscribedSymbols = next;

    if (toRemove.length > 0) {
      this.send({ type: 'unsubscribe', symbols: toRemove });
    }
    if (toAdd.length > 0) {
      this.send({ type: 'subscribe', symbols: toAdd });
    }
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }
}
