// middleware/rateLimiter.js
const rateLimitMap = new Map();

const FORGET_LIMIT = 5;
const BLOCK_TIME_MS = 5 * 60 * 1000; // 5 minutes

function rateLimiter(req, res, next) {
  const ip = req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress;
  const now = Date.now();

  const record = rateLimitMap.get(ip) || { count: 0, blockUntil: null };

  // If currently blocked
  if (record.blockUntil && record.blockUntil > now) {
    return res.status(429).json({
      message: "Too many requests from this IP. Try again in 5 minutes.",
    });
  }

  // Reset after block expires
  if (record.blockUntil && record.blockUntil <= now) {
    rateLimitMap.set(ip, { count: 1, blockUntil: null });
    return next();
  }

  record.count += 1;

  if (record.count > FORGET_LIMIT) {
    rateLimitMap.set(ip, {
      count: record.count,
      blockUntil: now + BLOCK_TIME_MS,
    });

    return res.status(429).json({
      message: "Too many requests from this IP. Try again in 5 minutes.",
    });
  }

  rateLimitMap.set(ip, record);
  next();
}

module.exports = rateLimiter;
