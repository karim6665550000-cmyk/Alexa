export function normalizePhoneNumber(value) {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  if (!/^\+?\d{8,15}$/.test(digits)) throw new Error('اكتب رقم هاتف صحيح من 8 إلى 15 رقم.');
  return digits.startsWith('+') ? digits : (digits.startsWith('0') && digits.length === 11 ? '+2' + digits : digits);
}

export function buildCallUrl(phone) {
  return 'tel:' + normalizePhoneNumber(phone);
}

export function buildWhatsAppUrl(phone, message) {
  const normalized = normalizePhoneNumber(phone).replace(/^\+/, '');
  const text = String(message || '').trim();
  if (!text) throw new Error('اكتب نص الرسالة الأول.');
  if (text.length > 4000) throw new Error('الرسالة طويلة جدًا؛ اختصرها.');
  return 'https://wa.me/' + normalized + '?text=' + encodeURIComponent(text);
}

export function parsePhoneCommand(value) {
  const text = String(value || '').trim();
  const call = text.match(/^(?:اتصل|كلم|رن)(?:\s+على)?\s+(\+?[\d\s-]{8,})$/i);
  if (call) return { type: 'call', phone: normalizePhoneNumber(call[1]) };
  const whatsapp = text.match(/^(?:ابعت|ارسل|اكتب)\s+(?:واتساب|رسالة\s+واتساب)\s+(?:ل|إلى)?\s*(\+?[\d\s-]{8,})\s*[:：-]?\s*(.+)$/i);
  if (whatsapp) return { type: 'whatsapp', phone: normalizePhoneNumber(whatsapp[1]), message: whatsapp[2].trim() };
  return null;
}
