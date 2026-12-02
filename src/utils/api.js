/**
 * Centralized API Client for PassGrid Safe
 * Uses VITE_API_URL in production (e.g. Render) and falls back to relative paths
 * so Vite's /api dev proxy routes requests cleanly without hardcoded localhost URLs.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

/**
 * Builds a full API URL from a relative endpoint path (e.g. '/api/passwords').
 */
export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * Executes a JSON fetch request against the centralized API base URL.
 */
export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, token, headers = {}, signal } = options;

  const finalHeaders = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const res = await fetch(apiUrl(path), {
    method,
    headers: finalHeaders,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    signal,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  return { res, data };
}
