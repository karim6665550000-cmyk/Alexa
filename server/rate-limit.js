export function createRateLimiter({ windowMs = 60_000, max = 10, now = () => Date.now(), keyGenerator = req => req.ip || req.socket?.remoteAddress || 'unknown', maxKeys = 5000 } = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isInteger(max) || max < 1) {
    throw new TypeError('Rate limiter windowMs and max must be positive values');
  }

  const buckets = new Map();

  return function rateLimit(req, res, next) {
    const time = now();
    const key = String(keyGenerator(req) || 'unknown').slice(0, 200);
    let bucket = buckets.get(key);

    if (!bucket || time >= bucket.resetAt) {
      bucket = { count: 0, resetAt: time + windowMs };
      buckets.delete(key);
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - time) / 1000))));
      return res.status(429).json({ error: 'طلبات التقييم كثيرة. حاول مرة أخرى بعد قليل.' });
    }

    if (buckets.size > maxKeys) {
      for (const [existingKey, existing] of buckets) {
        if (time >= existing.resetAt || buckets.size > maxKeys) buckets.delete(existingKey);
        if (buckets.size <= maxKeys) break;
      }
    }

    next();
  };
}
