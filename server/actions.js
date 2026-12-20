const ALLOWED_PROTOCOLS = new Set(['https:']);

export function prepareAction(input = {}) {
  if (input.action !== 'open_url') {
    throw Object.assign(new Error('الإجراء ده مش متاح حاليًا.'), { statusCode: 400 });
  }
  if (typeof input.url !== 'string' || input.url.length > 2048) {
    throw Object.assign(new Error('الرابط غير صالح.'), { statusCode: 400 });
  }
  let parsed;
  try { parsed = new URL(input.url.trim()); }
  catch { throw Object.assign(new Error('اكتب رابط كامل وصحيح.'), { statusCode: 400 }); }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol) || parsed.username || parsed.password || !parsed.hostname.includes('.')) {
    throw Object.assign(new Error('لأسباب الأمان، ألكسا تفتح روابط HTTPS العامة فقط.'), { statusCode: 400 });
  }
  return {
    action: 'open_url',
    url: parsed.toString(),
    host: parsed.hostname,
    confirmationRequired: true,
    message: `هفتح الموقع ${parsed.hostname} في صفحة جديدة. موافق؟`
  };
}
