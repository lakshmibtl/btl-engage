/** Direct Drupal URL for server-side fetches (PM2 / Node). */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8890').replace(/\/+$/, '');

const REALTIME_PORT = 8893;

/**
 * Browser-safe API base URL.
 * Routes through the Next.js same-origin rewrite (/drupal → :8890) so clients
 * only need port 8889 reachable and cookies stay on one origin.
 */
export function getApiUrl() {
  if (typeof window === 'undefined') {
    return API_URL;
  }
  return `${window.location.origin}/drupal`;
}

/** Socket.io realtime base (same host as page, port 8893). */
export function getRealtimeUrl() {
  if (typeof window === 'undefined') {
    try {
      const u = new URL(API_URL);
      return `${u.protocol}//${u.hostname}:${REALTIME_PORT}`;
    } catch (_) {
      return `http://172.30.0.190:${REALTIME_PORT}`;
    }
  }
  try {
    const pageHost = window.location.hostname || '172.30.0.190';
    const scheme = window.location.protocol === 'https:' ? 'https' : 'http';
    if (pageHost === 'localhost' || pageHost === '127.0.0.1') {
      try {
        const u = new URL(API_URL);
        return `${u.protocol}//${u.hostname}:${REALTIME_PORT}`;
      } catch (_) {
        return `http://172.30.0.190:${REALTIME_PORT}`;
      }
    }
    return `${scheme}://${pageHost}:${REALTIME_PORT}`;
  } catch (_) {
    return `http://172.30.0.190:${REALTIME_PORT}`;
  }
}
