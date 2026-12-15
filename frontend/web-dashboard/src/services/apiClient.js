import { mockRequest } from './mockApi';
import { clearSession, getToken } from './authStore';

const BASE_URL = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '';
const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
let redirectingToLogin = false;

const GET_CACHE_TTL_MS = 15_000;
const GET_CACHE_MAX_ENTRIES = 120;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const LONG_REQUEST_TIMEOUT_MS = 35_000;
const inFlightGets = new Map();
const getCache = new Map();
let cacheGeneration = 0;

const resolveTimeoutMs = (path, options) => {
  if (Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0) {
    return Number(options.timeoutMs);
  }
  if (
    path.includes('/chatbot/') ||
    path.includes('/audits/') ||
    path.includes('/monitoring/run') ||
    path.includes('/ai/trigger')
  ) {
    return LONG_REQUEST_TIMEOUT_MS;
  }
  return DEFAULT_REQUEST_TIMEOUT_MS;
};

const isCacheableGet = (path, options) => {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET' || options.noCache) return false;
  if (
    path.startsWith('/auth/') ||
    path.startsWith('/health') ||
    path.includes('/progress') ||
    path.includes('/monitoring/status')
  ) {
    return false;
  }
  return true;
};

export function clearApiCache() {
  cacheGeneration += 1;
  getCache.clear();
}

export async function apiRequest(path, options = {}) {
  if (USE_MOCK) return mockRequest(path, options);

  const method = String(options.method || 'GET').toUpperCase();
  const token = getToken();
  const cacheable = isCacheableGet(path, options);
  const cacheKey = cacheable ? `${token || 'anon'}|${options.raw ? 'raw' : 'data'}|${path}` : null;

  if (method !== 'GET') {
    cacheGeneration += 1;
    getCache.clear();
  }

  const startGen = cacheGeneration;

  if (cacheKey) {
    const cached = getCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < GET_CACHE_TTL_MS) {
      return cached.value;
    }
    if (inFlightGets.has(cacheKey)) {
      return inFlightGets.get(cacheKey);
    }
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const runFetch = async () => {
    const timeoutMs = resolveTimeoutMs(path, options);
    const controller = new AbortController();
    let timedOut = false;

    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let response;
    try {
      const fetchOptions = { ...options };
      delete fetchOptions.timeoutMs;
      response = await fetch(`${BASE_URL}${path}`, {
        ...fetchOptions,
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        const timeoutErr = new Error('Request timed out — server took too long to respond. Please retry.');
        timeoutErr.status = 408;
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
    const payload = await response.json().catch(() => null);

    if (
      response.status === 401 &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/setup-admin') &&
      !path.startsWith('/auth/change-password')
    ) {
      getCache.clear();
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

    const result = options.raw ? payload : payload?.data;
    if (cacheKey && startGen === cacheGeneration) {
      if (getCache.size >= GET_CACHE_MAX_ENTRIES) {
        const oldestKey = getCache.keys().next().value;
        if (oldestKey) getCache.delete(oldestKey);
      }
      getCache.set(cacheKey, { ts: Date.now(), value: result });
    }
    return result;
  };

  if (!cacheKey) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    inFlightGets.delete(cacheKey);
  });
  inFlightGets.set(cacheKey, promise);
  return promise;
}