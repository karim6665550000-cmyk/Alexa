const SEARCH_URL = 'https://api.tavily.com/search';

export function isSearchConfigured() {
  return Boolean(process.env.TAVILY_API_KEY);
}

export async function searchWeb(query, { limit = 5 } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.length > 300) {
    throw Object.assign(new Error('اكتب عبارة بحث من 1 إلى 300 حرف.'), { statusCode: 400 });
  }
  if (!isSearchConfigured()) {
    throw Object.assign(new Error('البحث محتاج ضبط TAVILY_API_KEY على الخادم.'), { statusCode: 503 });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(SEARCH_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query: query.trim(),
        search_depth: 'basic',
        topic: 'general',
        max_results: Math.min(Math.max(Number(limit) || 5, 1), 5),
        include_answer: false,
        include_raw_content: false
      })
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error('تعذر إكمال البحث على الإنترنت.'), { statusCode: 502 });
    const results = (data.results || []).slice(0, 5).map(item => ({
      title: String(item.title || 'نتيجة بدون عنوان').slice(0, 240),
      url: item.url,
      snippet: String(item.content || '').slice(0, 900),
      score: Number(item.score) || 0
    })).filter(item => typeof item.url === 'string' && /^https?:\/\//i.test(item.url));
    return results;
  } catch (error) {
    if (error.name === 'AbortError') throw Object.assign(new Error('البحث استغرق وقتًا أطول من اللازم.'), { statusCode: 504 });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
