const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'jwt',
  'jwt_secret',
  'token',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
]);

function redact(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== 'object') {
    return typeof value === 'bigint' ? value.toString() : value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: value.code };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redact(val, depth + 1);
    }
  }
  return out;
}

export function createLogger(serviceName, levelName = process.env.LOG_LEVEL || 'info') {
  const threshold = LEVELS[levelName] ?? LEVELS.info;

  const emit = (level, msg, meta) => {
    if ((LEVELS[level] ?? 20) < threshold) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      service: serviceName,
      msg,
      ...(meta !== undefined ? { meta: redact(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error' || level === 'warn') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  };

  return {
    debug: (msg, meta) => emit('debug', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
  };
}
