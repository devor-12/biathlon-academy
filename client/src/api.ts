let token: string | null = localStorage.getItem('ba_token');

export function setToken(t: string | null) {
  token = t;
  if (t) localStorage.setItem('ba_token', t);
  else localStorage.removeItem('ba_token');
}
export function getToken() {
  return token || '';
}

export async function api(path: string, opts: { method?: string; body?: any } = {}): Promise<any> {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err: any = new Error(data?.error || `Erreur ${res.status}`);
    err.status = res.status;
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('ba-unauthorized'));
    throw err;
  }
  return data;
}
