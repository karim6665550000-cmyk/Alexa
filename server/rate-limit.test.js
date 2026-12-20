import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from './rate-limit.js';

function response() {
  return {
    headers: {},
    statusCode: 200,
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('rate limiter allows requests within the configured window', () => {
  let time = 1_000;
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, now: () => time });
  let nextCalls = 0;
  for (let i = 0; i < 2; i += 1) {
    limiter({ ip: 'client-a' }, response(), () => { nextCalls += 1; });
  }
  assert.equal(nextCalls, 2);
});

test('rate limiter rejects excess requests and resets after the window', () => {
  let time = 1_000;
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: () => time });
  let nextCalls = 0;
  const req = { ip: 'client-a' };
  limiter(req, response(), () => { nextCalls += 1; });
  const blocked = response();
  limiter(req, blocked, () => { nextCalls += 1; });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['Retry-After']) > 0);
  assert.equal(nextCalls, 1);

  time += 60_001;
  limiter(req, response(), () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);
});

test('rate limits are isolated by client key', () => {
  const limiter = createRateLimiter({ max: 1 });
  let nextCalls = 0;
  limiter({ ip: 'client-a' }, response(), () => { nextCalls += 1; });
  limiter({ ip: 'client-b' }, response(), () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);
});

test('rate limiter rejects invalid configuration', () => {
  assert.throws(() => createRateLimiter({ max: 0 }), TypeError);
});
