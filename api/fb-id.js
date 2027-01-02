const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const ALLOWED_ORIGIN = 'https://phongpham-marketing.online';

// shortcut: in-memory limiter resets on cold start; upgrade to Upstash/Vercel KV if abused
const rateBuckets = new Map();

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const recent = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function statusForError(code) {
  if (code === 'RATE_LIMITED') return 429;
  if (code === 'INVALID_URL') return 400;
  if (code === 'NOT_FOUND') return 404;
  return 502;
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const origin = req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Chỉ hỗ trợ GET hoặc POST.' });
  }

  const rl = checkRateLimit(getClientIp(req));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).json({
      ok: false,
      code: 'RATE_LIMITED',
      error: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.`,
      elapsedMs: 0,
    });
  }

  try {
    const { resolveFacebookId } = await import('./_fb-extractor.mjs');
    let link = '';
    if (req.method === 'GET') {
      link = String(req.query?.url || req.query?.link || '');
    } else {
      const body = typeof req.body === 'string'
        ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
        : (req.body || {});
      link = String(body.url || body.link || '');
    }

    const result = await resolveFacebookId(link);
    const status = result.ok ? 200 : statusForError(result.code);
    return res.status(status).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, code: 'INTERNAL_ERROR', error: String(err?.message || err) });
  }
};
