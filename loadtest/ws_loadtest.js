import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const tickDeliveryLatencyMs = new Trend('tick_delivery_latency_ms', true);
const ticksReceived = new Counter('ticks_received');
const wsErrors = new Counter('ws_errors');

const BASE_HTTP = __ENV.BASE_HTTP || 'http://localhost:8080';
const BASE_WS = __ENV.BASE_WS || 'ws://localhost:8080/ws';
const ORIGIN = __ENV.ORIGIN || 'http://localhost:8080';
const TEST_EMAIL = __ENV.TEST_EMAIL || 'loadtest@tradex.local';
const TEST_PASSWORD = __ENV.TEST_PASSWORD || 'LoadTestPass123!';
const DURATION_SEC = Number(__ENV.HOLD_SECONDS || 60);

const SYMBOLS = [
  'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK',
  'HINDUNILVR', 'ITC', 'SBIN', 'BHARTIARTL', 'KOTAKBANK',
];

export const options = {
  scenarios: {
    ws_fans: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 3000 },
        { duration: `${DURATION_SEC}s`, target: 3000 },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    tick_delivery_latency_ms: ['p(95)<50'],
    ws_errors: ['count<10'],
  },
};

export function setup() {
  // Ensure test user exists and obtain httpOnly JWT cookie for WS upgrade auth
  const regPayload = JSON.stringify({
    fullName: 'Load Test User',
    email: TEST_EMAIL,
    password: TEST_PASSWORD,
  });
  http.post(`${BASE_HTTP}/api/auth/register`, regPayload, {
    headers: { 'Content-Type': 'application/json' },
  });

  const loginRes = http.post(
    `${BASE_HTTP}/api/auth/login`,
    JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  check(loginRes, { 'setup login succeeded': (r) => r.status === 200 });
  const setCookie = loginRes.headers['Set-Cookie'] || '';
  const match = /tradex_token=([^;]+)/.exec(setCookie);
  if (!match) {
    throw new Error('Failed to extract tradex_token cookie from login response');
  }
  return { cookie: `tradex_token=${match[1]}` };
}

export default function (data) {
  const params = {
    headers: {
      Origin: ORIGIN,
      Cookie: data.cookie,
    },
  };

  const res = ws.connect(BASE_WS, params, (socket) => {
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'subscribe', symbols: SYMBOLS }));
    });

    socket.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.type === 'tick' && msg.publishedAt) {
        const latency = Date.now() - Number(msg.publishedAt);
        if (latency >= 0 && latency < 60_000) {
          tickDeliveryLatencyMs.add(latency);
          ticksReceived.add(1);
        }
      }
    });

    socket.on('error', () => {
      wsErrors.add(1);
    });

    socket.setTimeout(() => {
      socket.close();
    }, DURATION_SEC * 1000);
  });

  const ok = check(res, { 'WS status 101': (r) => r && r.status === 101 });
  if (!ok) {
    wsErrors.add(1);
  }
  sleep(1);
}
