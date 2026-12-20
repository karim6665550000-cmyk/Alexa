import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationalTelemetry } from './telemetry.js';

test('records aggregate route metrics without retaining request details', () => {
  let clock = 1000;
  const telemetry = createOperationalTelemetry({ now: () => clock });
  telemetry.record({ method: 'POST', path: '/api/chat/stream?secret=ignored', statusCode: 200, durationMs: 25 });
  telemetry.record({ method: 'POST', path: '/api/chat/stream', statusCode: 502, durationMs: 75 });
  const result = telemetry.snapshot();
  assert.deepEqual(result.totals, { requests: 2, errors: 1 });
  assert.equal(result.routes[0].route, 'POST /api/chat/stream');
  assert.equal(result.routes[0].averageDurationMs, 50);
  assert.equal(result.routes[0].maxDurationMs, 75);
  assert.equal(result.routes[0].errorRate, 0.5);
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('groups dynamic improvement paths and ignores non-API routes', () => {
  const telemetry = createOperationalTelemetry();
  telemetry.record({ method: 'GET', path: '/api/improvement/proposals/secret-id', statusCode: 200 });
  telemetry.record({ method: 'GET', path: '/api/improvement/feedback', statusCode: 200 });
  telemetry.record({ method: 'GET', path: '/index.html', statusCode: 200 });
  const result = telemetry.snapshot();
  assert.equal(result.totals.requests, 2);
  assert.equal(result.routes[0].route, 'GET /api/improvement/*');
  assert.equal(result.routes[0].requests, 2);
});

test('caps route cardinality to avoid unbounded memory growth', () => {
  const telemetry = createOperationalTelemetry({ maxBuckets: 1 });
  telemetry.record({ method: 'GET', path: '/api/health', statusCode: 200 });
  telemetry.record({ method: 'POST', path: '/api/chat', statusCode: 200 });
  assert.equal(telemetry.snapshot().routes.length, 1);
});
