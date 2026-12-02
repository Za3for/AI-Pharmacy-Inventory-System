import { mockRequest } from './mockApi';
import { getToken } from './authStore';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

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

  if (!response.ok || payload?.success === false) {
    const details = Array.isArray(payload?.errors) ? payload.errors.join(' ') : '';
    const message =
      payload?.message ||
      payload?.error?.message ||
      `Request failed (${response.status})`;
    const error = new Error(details ? `${message}: ${details}` : message);
    error.status = response.status;
    throw error;
  }

  return payload?.data ?? payload;
}
