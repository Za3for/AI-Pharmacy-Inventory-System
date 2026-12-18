import { clearApiCache } from './apiClient';
import { getToken } from './authStore';

const BASE_URL = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '';

/**
 * Subscribe to the authenticated branch-scoped SSE stream at `/api/notifications/stream`.
 * Uses `fetch` + `ReadableStream` so the `Authorization: Bearer` header can be sent.
 * Automatically reconnects with exponential backoff and dispatches `notifications-updated`
 * and `realtime-event` on the window whenever a server event arrives.
 */
export function startRealtimeStream() {
  let stopped = false;
  let controller = null;
  let reconnectTimer = null;
  let attempt = 0;

  const dispatchEvent = (eventName, data) => {
    clearApiCache();
    window.dispatchEvent(new CustomEvent('realtime-event', { detail: { event: eventName, data } }));
    window.dispatchEvent(new CustomEvent('notifications-updated', { detail: { event: eventName, data } }));
  };

  const scheduleReconnect = () => {
    if (stopped) return;
    const delayMs = Math.min(30_000, 3_000 * 2 ** Math.min(attempt, 3));
    attempt += 1;
    reconnectTimer = setTimeout(connect, delayMs);
  };

  const connect = async () => {
    if (stopped) return;
    const token = getToken();
    if (!token) return;

    controller = new AbortController();
    try {
      const res = await fetch(`${BASE_URL}/api/notifications/stream`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        if (res.status === 401 || res.status === 403) return;
        scheduleReconnect();
        return;
      }

      attempt = 0;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split(/\r?\n/);
          let eventName = 'message';
          const dataLines = [];
          for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0 || eventName === 'connected') continue;
          let parsed = null;
          try {
            parsed = JSON.parse(dataLines.join('\n'));
          } catch {
            parsed = { raw: dataLines.join('\n') };
          }
          dispatchEvent(eventName, parsed);
        }
      }
      scheduleReconnect();
    } catch {
      if (!stopped) scheduleReconnect();
    }
  };

  connect();

  return () => {
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (controller) controller.abort();
  };
}
