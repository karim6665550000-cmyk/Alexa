const DEFAULT_ORIGINS = new Set([
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://alalamy-transfer-pro-production.up.railway.app',
  'https://alalamy-transfer-pro-production-9acb0700.up.railway.app'
]);

export function getCorsHeaders(origin, configuredOrigins = '') {
  if (!origin) return null;
  const allowed = new Set(DEFAULT_ORIGINS);
  for (const value of String(configuredOrigins).split(',')) {
    const candidate = value.trim();
    if (candidate) allowed.add(candidate);
  }
  if (!allowed.has(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin'
  };
}
