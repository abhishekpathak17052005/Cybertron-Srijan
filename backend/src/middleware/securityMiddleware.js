/**
 * Lightweight security headers middleware (Helmet-equivalent, zero external dependency).
 */
export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  next();
}

/**
 * In-memory sliding-window rate limiter factory.
 */
export function createRateLimiter({ windowMs = 60_000, max = 30, message = "Too many requests. Please slow down." } = {}) {
  const buckets = new Map();

  // Periodic cleanup to prevent memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, Math.max(windowMs, 60_000));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const list = (buckets.get(ip) || []).filter((t) => now - t < windowMs);

    if (list.length >= max) {
      return res.status(429).json({
        success: false,
        error: message,
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      });
    }

    list.push(now);
    buckets.set(ip, list);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - list.length)));
    next();
  };
}

export default { securityHeaders, createRateLimiter };
