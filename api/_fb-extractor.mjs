import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_HOST_RE = /^(?:[a-z0-9-]+\.)?(?:facebook\.com|fb\.com|fb\.watch)$/i;
const TRACKING_PARAMS = ['fbclid', 'mibextid', 'ref', 'refid', 'rdid', 'share_url', '__cft__[0]', '__tn__'];

const CACHE_TTL_MS = Number(process.env.CACHE_TTL_MS || 5 * 60 * 1000);
const MAX_CACHE_ENTRIES = Number(process.env.MAX_CACHE_ENTRIES || 1000);
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 15000);
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = Number(process.env.MAX_HTML_BYTES || 5 * 1024 * 1024);

const cache = new Map();

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

function decodeHtmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

export function isAllowedFacebookHost(hostname) {
  return ALLOWED_HOST_RE.test(String(hostname || '').toLowerCase());
}

function isPrivateOrReservedIp(ip) {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true; // Link-local
    if (normalized.startsWith('ff')) return true; // Multicast
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafeTargetUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw Object.assign(new Error('Link không hợp lệ.'), { code: 'INVALID_URL' });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Chỉ hỗ trợ giao thức http/https.'), { code: 'INVALID_URL' });
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw Object.assign(new Error('Cổng (port) không được phép truy cập.'), { code: 'INVALID_URL' });
  }
  if (parsed.username || parsed.password) {
    throw Object.assign(new Error('URL không được chứa thông tin đăng nhập.'), { code: 'INVALID_URL' });
  }
  if (!isAllowedFacebookHost(parsed.hostname)) {
    throw Object.assign(
      new Error('Link không hợp lệ. Vui lòng nhập URL Facebook (facebook.com, fb.com, fb.watch).'),
      { code: 'INVALID_URL' }
    );
  }
  if (net.isIP(parsed.hostname) && isPrivateOrReservedIp(parsed.hostname)) {
    throw Object.assign(new Error('Địa chỉ IP không được phép truy cập.'), { code: 'INVALID_URL' });
  }

  let records;
  try {
    records = await dns.lookup(parsed.hostname, { all: true });
  } catch {
    throw Object.assign(new Error('Không thể phân giải tên miền Facebook.'), { code: 'FETCH_FAILED' });
  }
  if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
    throw Object.assign(new Error('Tên miền trỏ tới địa chỉ không được phép.'), { code: 'INVALID_URL' });
  }
  return parsed.toString();
}

export function normalizeUrl(raw) {
  let trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = 'https://' + trimmed;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
  if (parsed.username || parsed.password) return null;
  if (!isAllowedFacebookHost(parsed.hostname)) return null;

  for (const key of TRACKING_PARAMS) {
    parsed.searchParams.delete(key);
  }
  parsed.hash = '';
  return parsed.toString();
}

function getFromCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts >= CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  // Refresh insertion order for simple LRU behavior
  cache.delete(key);
  cache.set(key, entry);
  return entry.data;
}

function setInCache(key, data) {
  if (cache.has(key)) cache.delete(key);
  while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { ts: Date.now(), data });
}

function extractFromUrl(urlStr) {
  let u;
  try {
    u = new URL(urlStr);
  } catch {
    return null;
  }
  const pathname = u.pathname;
  const sp = u.searchParams;

  if (sp.get('story_fbid') && /^\d+$/.test(sp.get('story_fbid'))) {
    return { id: sp.get('story_fbid'), type: 'post', source: 'url_param:story_fbid' };
  }
  if (sp.get('fbid') && /^\d+$/.test(sp.get('fbid'))) {
    return { id: sp.get('fbid'), type: 'photo', source: 'url_param:fbid' };
  }
  if (sp.get('v') && /^\d+$/.test(sp.get('v'))) {
    return { id: sp.get('v'), type: 'video', source: 'url_param:v' };
  }
  if (pathname.includes('/profile.php') && sp.get('id') && /^\d+$/.test(sp.get('id'))) {
    return { id: sp.get('id'), type: 'profile', source: 'url_param:id' };
  }

  const pathPatterns = [
    [/\/posts\/(?:[^/]+\/)?(\d{5,})(?:\/|$)/i, 'post', 'url_path:posts'],
    [/\/permalink\/(\d{5,})(?:\/|$)/i, 'post', 'url_path:permalink'],
    [/\/videos\/(?:[^/]+\/)?(\d{5,})(?:\/|$)/i, 'video', 'url_path:videos'],
    [/\/reel\/(\d{5,})(?:\/|$)/i, 'reel', 'url_path:reel'],
    [/\/groups\/(\d{5,})(?:\/|$)/i, 'group', 'url_path:groups'],
    [/\/pages\/[^/]+\/(\d{5,})(?:\/|$)/i, 'page', 'url_path:pages'],
    [/\/events\/(\d{5,})(?:\/|$)/i, 'event', 'url_path:events'],
    [/\/photos\/[^/]+\/(\d{5,})(?:\/|$)/i, 'photo', 'url_path:photos'],
    [/^\/(\d{5,})\/?$/, 'profile', 'url_path:uid'],
  ];

  for (const [re, type, source] of pathPatterns) {
    const m = pathname.match(re);
    if (m) return { id: m[1], type, source };
  }
  return null;
}

function inferTypeFromUrl(urlStr) {
  if (/\/posts\//i.test(urlStr) || /story_fbid=/i.test(urlStr) || /\/permalink/i.test(urlStr)) return 'post';
  if (/\/reel\//i.test(urlStr)) return 'reel';
  if (/\/videos\//i.test(urlStr) || /fb\.watch/i.test(urlStr)) return 'video';
  if (/\/photos?\//i.test(urlStr) || /fbid=/i.test(urlStr)) return 'photo';
  if (/\/groups\//i.test(urlStr)) return 'group';
  if (/\/events\//i.test(urlStr)) return 'event';
  return 'profile';
}

function extractFromHtml(html, finalUrl) {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : null;

  const ogUrlMatch = html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i);
  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  const canonicalUrl = decodeHtmlEntities(
    (ogUrlMatch && ogUrlMatch[1]) || (canonicalMatch && canonicalMatch[1]) || finalUrl
  );

  for (const [label, candidate] of [
    ['og:url', ogUrlMatch?.[1]],
    ['canonical', canonicalMatch?.[1]],
  ]) {
    if (!candidate) continue;
    const hit = extractFromUrl(decodeHtmlEntities(candidate));
    if (hit) {
      return { ...hit, source: `${label} -> ${hit.source}`, title, canonicalUrl };
    }
  }

  const appLinkMatch = html.match(
    /property=["']al:(?:android|ios):url["'][^>]*content=["']fb:\/\/(profile|page|group|user|event|photo|video)\/(\d+)["']/i
  );
  if (appLinkMatch) {
    return {
      id: appLinkMatch[2],
      type: appLinkMatch[1].toLowerCase() === 'user' ? 'profile' : appLinkMatch[1].toLowerCase(),
      source: 'meta:app_link',
      title,
      canonicalUrl,
    };
  }

  const urlType = inferTypeFromUrl(finalUrl);
  const jsonPatterns =
    urlType === 'post'
      ? [
          ['"post_id":"(\\d{5,})"', 'post', 'json:post_id'],
          ['"top_level_post_id":"(\\d{5,})"', 'post', 'json:top_level_post_id'],
          ['"subscription_target_id":"(\\d{5,})"', 'post', 'json:subscription_target_id'],
          ['"share_fbid":"(\\d{5,})"', 'post', 'json:share_fbid'],
        ]
      : urlType === 'group'
        ? [
            ['"groupID":"(\\d{5,})"', 'group', 'json:groupID'],
            ['"group_id":"(\\d{5,})"', 'group', 'json:group_id'],
            ['"entity_id":"(\\d{5,})"', 'group', 'json:entity_id'],
          ]
        : [
            ['"userID":"(\\d{5,})"', 'profile', 'json:userID'],
            ['"delegate_page_id":"(\\d{5,})"', 'page', 'json:delegate_page_id'],
            ['"page_id":"(\\d{5,})"', 'page', 'json:page_id'],
            ['"entity_id":"(\\d{5,})"', 'profile', 'json:entity_id'],
            ['"post_id":"(\\d{5,})"', 'post', 'json:post_id'],
          ];

  for (const [pattern, type, source] of jsonPatterns) {
    const m = html.match(new RegExp(pattern));
    if (m) {
      return { id: m[1], type, source, title, canonicalUrl };
    }
  }
  return null;
}

async function readResponseWithLimit(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let received = 0;
  let text = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      break;
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return text;
}

async function fetchWithSafeRedirects(initialUrl, signal) {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafeTargetUrl(currentUrl);

    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: FETCH_HEADERS,
      signal,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      // Validate next hop before following
      await assertSafeTargetUrl(nextUrl);
      currentUrl = nextUrl;

      // Early exit if redirected URL already contains numeric ID
      if (extractFromUrl(currentUrl)) {
        return { res: null, finalUrl: currentUrl };
      }
      continue;
    }

    return { res, finalUrl: currentUrl };
  }

  throw Object.assign(new Error('Quá nhiều bước chuyển hướng.'), { code: 'FETCH_FAILED' });
}

// Placeholder hook for optional future proxy pool or third-party fallback API
async function fallbackResolve(_url) {
  return null;
}

export async function resolveFacebookId(rawUrl) {
  const startedAt = Date.now();
  const inputUrl = normalizeUrl(rawUrl);

  if (!inputUrl) {
    return {
      ok: false,
      code: 'INVALID_URL',
      error: 'Link không hợp lệ. Vui lòng nhập URL Facebook (facebook.com, fb.com, fb.watch).',
      elapsedMs: Date.now() - startedAt,
    };
  }

  const cached = getFromCache(inputUrl);
  if (cached) {
    return { ...cached, cached: true, elapsedMs: Date.now() - startedAt };
  }

  // Stage 1: Direct URL regex (0ms, no network)
  const direct = extractFromUrl(inputUrl);
  if (direct) {
    const data = {
      ok: true,
      id: direct.id,
      type: direct.type,
      source: direct.source,
      title: null,
      canonicalUrl: inputUrl,
      inputUrl,
      cached: false,
      elapsedMs: Date.now() - startedAt,
    };
    setInCache(inputUrl, data);
    return data;
  }

  // Stage 2 & 3: Safe manual redirects + capped HTML read
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let fetchResult;
  try {
    fetchResult = await fetchWithSafeRedirects(inputUrl, controller.signal);
  } catch (err) {
    clearTimeout(timeout);
    const code = err.code || 'FETCH_FAILED';
    const message =
      err.name === 'AbortError'
        ? 'Không thể kết nối tới Facebook (hết thời gian chờ).'
        : err.message || 'Không thể kết nối tới Facebook.';
    return { ok: false, code, error: message, elapsedMs: Date.now() - startedAt };
  }
  clearTimeout(timeout);

  const { res, finalUrl } = fetchResult;
  const fromRedirect = extractFromUrl(finalUrl);
  if (fromRedirect) {
    const data = {
      ok: true,
      id: fromRedirect.id,
      type: fromRedirect.type,
      source: `redirect -> ${fromRedirect.source}`,
      title: null,
      canonicalUrl: finalUrl,
      inputUrl,
      cached: false,
      elapsedMs: Date.now() - startedAt,
    };
    setInCache(inputUrl, data);
    return data;
  }

  if (!res || !res.ok) {
    const fbResult = await fallbackResolve(inputUrl);
    if (fbResult) {
      setInCache(inputUrl, fbResult);
      return fbResult;
    }
    return {
      ok: false,
      code: 'FETCH_FAILED',
      error: `Facebook trả về mã lỗi HTTP ${res ? res.status : 'unknown'}. Link có thể ở chế độ riêng tư hoặc bị giới hạn.`,
      elapsedMs: Date.now() - startedAt,
    };
  }

  const html = await readResponseWithLimit(res, MAX_HTML_BYTES);
  const extracted = extractFromHtml(html, finalUrl);
  if (!extracted) {
    const fbResult = await fallbackResolve(inputUrl);
    if (fbResult) {
      setInCache(inputUrl, fbResult);
      return fbResult;
    }
    return {
      ok: false,
      code: 'NOT_FOUND',
      error:
        'Không tìm thấy ID trong trang này. Có thể bài viết/profile đang ở chế độ riêng tư hoặc Facebook yêu cầu đăng nhập.',
      elapsedMs: Date.now() - startedAt,
    };
  }

  const data = {
    ok: true,
    ...extracted,
    inputUrl,
    cached: false,
    elapsedMs: Date.now() - startedAt,
  };
  setInCache(inputUrl, data);
  return data;
}
