export const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

let refreshing = null;

export function clearTokens() {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
}

export async function logoutSession() {
  try {
    const res = await authFetch('/auth/logout', { method: 'POST' });
    if (!res.ok && res.status !== 401) {
      throw new Error(`Backend logout failed (${res.status}).`);
    }
  } finally {
    clearTokens();
  }
}

// Refresh tokens are single-use, so concurrent callers share one request.
export function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) return null;
      const res = await fetch(`${API}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 401) clearTokens();
        return null;
      }
      const data = await res.json();
      localStorage.setItem('accessToken', data.accessToken);
      localStorage.setItem('refreshToken', data.refreshToken);
      return data;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function authFetch(path, options = {}) {
  const send = () => fetch(`${API}${path}`, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${localStorage.getItem('accessToken')}` },
  });
  let res = await send();
  if (res.status === 401 && await refreshSession()) res = await send();
  return res;
}
