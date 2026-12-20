import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCallUrl, buildWhatsAppUrl, normalizePhoneNumber, parsePhoneCommand } from '../src/device-control.js';

test('normalizes Egyptian mobile numbers for international links', () => {
  assert.equal(normalizePhoneNumber('010 1234 5678'), '+201012345678');
});

test('builds a dialer URI without placing the call itself', () => {
  assert.equal(buildCallUrl('01012345678'), 'tel:+201012345678');
});

test('builds an encoded WhatsApp draft link', () => {
  const url = new URL(buildWhatsAppUrl('01012345678', 'صباح الخير'));
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/201012345678');
  assert.equal(url.searchParams.get('text'), 'صباح الخير');
});

test('parses explicit call and WhatsApp commands', () => {
  assert.deepEqual(parsePhoneCommand('اتصل على 01012345678'), { type: 'call', phone: '+201012345678' });
  assert.deepEqual(parsePhoneCommand('ابعت واتساب 01012345678 صباح الخير'), { type: 'whatsapp', phone: '+201012345678', message: 'صباح الخير' });
});

test('rejects malformed numbers and empty or oversized messages', () => {
  assert.throws(() => buildCallUrl('abc'));
  assert.throws(() => buildWhatsAppUrl('01012345678', ' '));
  assert.throws(() => buildWhatsAppUrl('01012345678', 'x'.repeat(4001)));
});
