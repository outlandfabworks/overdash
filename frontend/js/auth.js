/**
 * auth.js — shared auth token helper.
 *
 * The backend injects the token into the served index.html as:
 *   <meta name="overdash-token" content="<token>">
 *
 * All mutating API calls (PUT, POST) must include:
 *   Authorization: Bearer <token>
 *
 * Usage:
 *   import { authHeaders, authFetch } from './auth.js';
 *   await authFetch('/api/reset_trip', { method: 'POST' });
 */

export const API_TOKEN = document.querySelector('meta[name="overdash-token"]')
  ?.getAttribute('content') ?? '';

/** Returns headers object with Authorization set. */
export function authHeaders(extra = {}) {
  return { 'Authorization': `Bearer ${API_TOKEN}`, ...extra };
}

/** Drop-in replacement for fetch() that automatically adds the auth header. */
export function authFetch(url, options = {}) {
  // Default to JSON only for string bodies (layouts, settings). A FormData body
  // must go out without a Content-Type so the browser can add the multipart
  // boundary; forcing JSON here made every image upload fail with a 500.
  const wantsJson = typeof options.body === 'string' && !('Content-Type' in (options.headers ?? {}));
  return fetch(url, {
    ...options,
    headers: {
      ...authHeaders(options.headers ?? {}),
      ...(wantsJson ? { 'Content-Type': 'application/json' } : {}),
    },
  });
}
