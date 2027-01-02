const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_SEC = 60;
const RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_SEC * 1000;
const MAX_BUCKETS = 5000;
const ALLOWED_ORIGIN = 'https://phongpham-marketing.online';

const rateBuckets = new Map();

function getClientIp(req) {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  const vercelIp = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelIp === 'string' && vercelIp.trim()) return vercelIp.split(',')[0].trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkMemoryRateLimit(ip) {
  const now = Date.now();
  if (rateBuckets.size >= 500) {
    for (const [k, tsList] of rateBuckets) {
      const alive = tsList.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (alive.length) rateBuckets.set(k, alive);
      else rateBuckets.delete(k);
    }
    while (rateBuckets.size >= MAX_BUCKETS) {
      rateBuckets.delete(rateBuckets.keys().next().value);
    }
  }
  const recent = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

async function checkUpstashRateLimit(ip) {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  const key = `rl:fb-id:${ip}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, RATE_LIMIT_WINDOW_SEC, 'NX'],
        ['TTL', key],
      ]),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const count = Number(data?.[0]?.result || 0);
    const ttl = Number(data?.[2]?.result || RATE_LIMIT_WINDOW_SEC);
    if (count > RATE_LIMIT_MAX) {
      return { allowed: false, retryAfterSec: Math.max(1, ttl > 0 ? ttl : RATE_LIMIT_WINDOW_SEC) };
    }
    return { allowed: true, retryAfterSec: 0 };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkRateLimit(ip) {
  const distributed = await checkUpstashRateLimit(ip);
  return distributed || checkMemoryRateLimit(ip);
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

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Chỉ hỗ trợ POST.' });
  }

  const rl = await checkRateLimit(getClientIp(req));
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
    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
      : (req.body || {});
    const link = String(body.url || body.link || '');

    const result = await resolveFacebookId(link);
    const status = result.ok ? 200 : statusForError(result.code);
    if (!result.ok) {
      return res.status(status).json({ ok: false, code: result.code, error: result.error });
    }
    return res.status(200).json({
      ok: true,
      id: result.id,
      type: result.type,
      title: result.title || null,
      canonicalUrl: result.canonicalUrl || null,
    });
  } catch {
    return res.status(500).json({ ok: false, code: 'INTERNAL_ERROR', error: 'Lỗi máy chủ, vui lòng thử lại.' });
  }
};
