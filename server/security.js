export function applySecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=()');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
}

export function getClientIp(request) {
  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
    const candidate = first?.trim();
    if (candidate && candidate.length <= 128 && /^[\w.:-]+$/.test(candidate)) {
      return candidate;
    }
  }
  return request.socket?.remoteAddress ?? 'unknown';
}

export function isTrustedBrowserOrigin(request) {
  const fetchSite = String(request.headers['sec-fetch-site'] ?? '').trim().toLowerCase();
  if (fetchSite && !['same-origin', 'same-site', 'none'].includes(fetchSite)) {
    return false;
  }

  const origin = request.headers.origin;
  if (!origin || fetchSite === 'same-origin') {
    return true;
  }

  const allowed = new Set(
    (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),
  );

  try {
    const parsed = new URL(origin);
    if (allowed.has(parsed.origin)) return true;
    const host = String(request.headers.host ?? '').trim().toLowerCase();
    return Boolean(host) && parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function createRateLimiter({ windowMs = 60000, max = 30, maxEntries = 4096 } = {}) {
  const records = new Map();

  function sweep(now) {
    for (const [key, entry] of records) {
      if (entry.expiresAt <= now) records.delete(key);
    }
  }

  return {
    check(key) {
      const now = Date.now();
      if (records.size >= maxEntries) sweep(now);

      const current = records.get(key);
      if (current && current.expiresAt > now) {
        if (current.count >= max) {
          return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.expiresAt - now) / 1000)) };
        }
        current.count++;
        return { allowed: true, remaining: max - current.count };
      }

      if (!records.has(key) && records.size >= maxEntries) {
        return { allowed: false, retryAfter: Math.max(1, Math.ceil(windowMs / 1000)) };
      }

      records.set(key, { count: 1, expiresAt: now + windowMs });
      return { allowed: true, remaining: max - 1 };
    },
    reset(key) {
      records.delete(key);
    },
  };
}
