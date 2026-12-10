import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';
import API_URL from '../../config';

let refreshing = null;
let expiredHandler = () => {};

export const onSessionExpired = (handler) => { expiredHandler = handler; };

export const saveTokens = async (data) => {
  await AsyncStorage.setItem('accessToken', data.accessToken);
  await AsyncStorage.setItem('refreshToken', data.refreshToken);
};

export const clearTokens = () => AsyncStorage.multiRemove(['accessToken', 'refreshToken']);

export async function logoutSession() {
  try {
    const res = await authFetch('/auth/logout', { method: 'POST' });
    if (!res.ok && res.status !== 401) {
      throw new Error(`Backend logout failed (${res.status}).`);
    }
  } finally {
    await clearTokens();
  }
}

// Refresh tokens are single-use, so concurrent callers share one request.
export function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = await AsyncStorage.getItem('refreshToken');
      if (!refreshToken) return null;
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 401) {
          await clearTokens();
          expiredHandler();
        }
        return null;
      }
      const data = await res.json();
      await saveTokens(data);
      return data;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function authFetch(path, options = {}) {
  const send = async () => fetch(`${API_URL}${path}`, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${await AsyncStorage.getItem('accessToken')}` },
  });
  let res = await send();
  if (res.status === 401 && await refreshSession()) res = await send();
  return res;
}

/** Socket that always presents the latest access token. Call dispose() to close. */
export function createSocket() {
  const socket = io(API_URL, {
    auth: (cb) => { AsyncStorage.getItem('accessToken').then((token) => cb({ token })); },
  });
  let retry;
  // A rejected handshake is not retried automatically: refresh, then reconnect.
  socket.on('connect_error', () => {
    if (socket.active) return;
    clearTimeout(retry);
    retry = setTimeout(async () => {
      try { await refreshSession(); } catch (e) { console.log('Refresh error', e); }
      if (await AsyncStorage.getItem('refreshToken')) socket.connect();
    }, 3000);
  });
  socket.dispose = () => { clearTimeout(retry); socket.disconnect(); };
  return socket;
}
