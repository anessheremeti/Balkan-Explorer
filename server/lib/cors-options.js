import { log } from './logger.js';

// The site's own domains are always allowed in production. They live in code
// rather than only in FRONTEND_URL because a domain switch that missed that
// setting blocked every API call from the live site ("Failed to fetch").
const SITE_ORIGINS = [
  'https://balkan-explorer.site',
  'https://www.balkan-explorer.site',
];

const LOCALHOST_RE = /^https?:\/\/localhost:\d+$/;

// FRONTEND_URL adds further origins, comma-separated (e.g. the *.netlify.app one).
export function buildCorsOptions({ frontendUrl = '', isProd = false } = {}) {
  const extra = frontendUrl.split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const allowed = new Set([...SITE_ORIGINS, ...extra]);

  return {
    origin(origin, callback) {
      // No origin = same-origin request or curl. Development also accepts any
      // localhost port, since Vite picks another when 5173 is busy.
      const ok = !origin || (isProd ? allowed.has(origin) : LOCALHOST_RE.test(origin));
      if (!ok) log.warn('CORS: origin not allowed', { origin });
      // false (not an Error) omits the CORS headers, so the browser blocks the
      // call without the server answering 500.
      callback(null, ok);
    },
    maxAge: 600, // let browsers reuse a preflight answer for 10 minutes
  };
}
