const MAX_ROUTE_BUCKETS = 32;

function routeBucket(path) {
  const pathname = path.split('?')[0];
  if (pathname === '/api/chat' || pathname === '/api/chat/stream') return pathname;
  if (pathname === '/api/live-token') return pathname;
  if (pathname === '/api/search') return pathname;
  if (pathname.startsWith('/api/improvement/')) return '/api/improvement/*';
  if (pathname.startsWith('/api/actions/')) return '/api/actions/*';
  return '/api/other';
}

export function createOperationalTelemetry({ now = () => Date.now(), maxBuckets = MAX_ROUTE_BUCKETS } = {}) {
  const buckets = new Map();
  let startedAt = now();

  function record({ method = 'GET', path = '/', statusCode = 0, durationMs = 0 }) {
    if (!path.startsWith('/api/')) return;
    const key = `${String(method).toUpperCase()} ${routeBucket(path)}`;
    let item = buckets.get(key);
    if (!item) {
      if (buckets.size >= maxBuckets) return;
      item = { route: key, requests: 0, errors: 0, totalDurationMs: 0, maxDurationMs: 0, lastStatusClass: null };
      buckets.set(key, item);
    }
    const duration = Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0;
    const status = Number(statusCode) || 0;
    item.requests += 1;
    if (status >= 400 || status === 0) item.errors += 1;
    item.totalDurationMs += duration;
    item.maxDurationMs = Math.max(item.maxDurationMs, duration);
    item.lastStatusClass = status ? `${Math.floor(status / 100)}xx` : 'unknown';
  }

  function snapshot() {
    const routes = [...buckets.values()].map(item => ({
      ...item,
      averageDurationMs: item.requests ? Math.round(item.totalDurationMs / item.requests) : 0,
      errorRate: item.requests ? Number((item.errors / item.requests).toFixed(3)) : 0
    }));
    return {
      startedAt: new Date(startedAt).toISOString(),
      generatedAt: new Date(now()).toISOString(),
      privacy: 'Aggregate route metrics only. No request bodies, conversation text, IP addresses, user agents, query strings, or credentials are stored.',
      totals: routes.reduce((sum, item) => ({
        requests: sum.requests + item.requests,
        errors: sum.errors + item.errors
      }), { requests: 0, errors: 0 }),
      routes
    };
  }

  function reset() {
    buckets.clear();
    startedAt = now();
  }

  return { record, snapshot, reset };
}

export function createTelemetryMiddleware(telemetry, { now = () => Date.now() } = {}) {
  return (req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const started = now();
    res.once('finish', () => telemetry.record({
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: now() - started
    }));
    next();
  };
}
