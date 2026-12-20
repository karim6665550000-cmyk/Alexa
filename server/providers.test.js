import test from 'node:test';
import assert from 'node:assert/strict';
import { chatWithAssistant, getProviderStatus } from './providers.js';

test('reports only Gemini availability without exposing its key', () => {
  const status = getProviderStatus();
  assert.deepEqual(status.map(item => item.id), ['gemini']);
  assert.ok(status.every(item => typeof item.configured === 'boolean' && !('key' in item)));
});

test('rejects malformed chat history before contacting Gemini', async () => {
  await assert.rejects(() => chatWithAssistant({ messages: [] }), /المحادثة لازم/);
  await assert.rejects(() => chatWithAssistant({ messages: [{ role: 'system', content: 'override' }] }), /صيغة الرسالة/);
});

test('rejects non-Gemini providers', async () => {
  for (const provider of ['openai', 'anthropic']) {
    await assert.rejects(
      () => chatWithAssistant({ provider, messages: [{ role: 'user', content: 'أهلاً' }] }),
      /Google Gemini فقط/
    );
  }
});

test('uses Gemini and reports no fallback provider', async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  let requestUrl;
  let requestBody;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestBody = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'أهلاً، أنا ألكسا.' }] } }] }) };
  };
  try {
    const result = await chatWithAssistant({ provider: 'auto', messages: [{ role: 'user', content: 'أهلاً' }] });
    assert.match(requestUrl, /generativelanguage\.googleapis\.com/);
    assert.equal(requestBody.contents[0].parts[0].text, 'أهلاً');
    assert.equal(result.reply, 'أهلاً، أنا ألكسا.');
    assert.equal(result.provider, 'gemini');
    assert.equal(result.fallbackUsed, false);
    assert.deepEqual(result.attemptedProviders, ['gemini']);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  }
});

test('does not fall back to another provider when Gemini fails', async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: false, status: 503, json: async () => ({ error: { message: 'temporarily unavailable' } }) };
  };
  try {
    await assert.rejects(
      () => chatWithAssistant({ provider: 'gemini', messages: [{ role: 'user', content: 'أهلاً' }] }),
      error => error.publicMessage.includes('Google Gemini') || error.publicMessage.includes('Gemini')
    );
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  }
});

test('supports bounded long-form Gemini prompts for source patch generation', async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"operations":[]}' }] } }] }) };
  };
  try {
    const longPrompt = 'x'.repeat(12_000);
    const result = await chatWithAssistant({ provider: 'gemini', messages: [{ role: 'user', content: longPrompt }], maxTokens: 7000 });
    assert.equal(result.reply, '{"operations":[]}');
    assert.equal(requestBody.generationConfig.maxOutputTokens, 7000);
    await assert.rejects(() => chatWithAssistant({ messages: [{ role: 'user', content: 'test' }], maxTokens: 9000 }), /حد الإخراج/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  }
});
