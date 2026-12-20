import test from 'node:test';
import assert from 'node:assert/strict';
import { getCorsHeaders } from './cors.js';

test('allows the Capacitor Android and iOS origins', () => {
  assert.equal(getCorsHeaders('https://localhost')['Access-Control-Allow-Origin'], 'https://localhost');
  assert.equal(getCorsHeaders('capacitor://localhost')['Access-Control-Allow-Origin'], 'capacitor://localhost');
});

test('allows the deployed Alexa web app origin', () => {
  const origin = 'https://alalamy-transfer-pro-production.up.railway.app';
  assert.equal(getCorsHeaders(origin)['Access-Control-Allow-Origin'], origin);
});

test('allows explicitly configured web app origins', () => {
  const headers = getCorsHeaders('https://alexa.example.com', 'https://alexa.example.com, https://staging.example.com');
  assert.equal(headers['Access-Control-Allow-Origin'], 'https://alexa.example.com');
});

test('does not allow arbitrary origins or reflect them', () => {
  assert.equal(getCorsHeaders('https://untrusted.example'), null);
});

test('does not add CORS headers for native requests without an Origin header', () => {
  assert.equal(getCorsHeaders(undefined), null);
});
