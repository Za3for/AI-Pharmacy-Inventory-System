import { mockRequest } from './mockApi';
import { clearSession, getToken } from './authStore';

const BASE_URL = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '';
const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
let redirectingToLogin = false;

export async function apiRequest(path, options = {}) {
  if (USE_MOCK) return mockRequest(path, options);

  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const payload = await response.json().catch(() => null);

  if (
    response.status === 401 &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/setup-admin') &&
    !path.startsWith('/auth/change-password')
  ) {
    clearSession();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login' && !redirectingToLogin) {
      redirectingToLogin = true;
      window.location.assign('/login');
    }
  }

  if (!response.ok || payload?.success === false) {
    const detail = Array.isArray(payload?.errors) && payload.errors.length > 0 ? ` (${payload.errors.join(', ')})` : '';
    const msg = payload?.message || payload?.error?.message || `Request failed (${response.status})`;
    const error = new Error(`${msg}${detail}`);
    error.status = response.status;
    throw error;
  }
  if (options.raw) return payload;
  return payload?.data;
}