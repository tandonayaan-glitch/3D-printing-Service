export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

let csrf = '';
export const setCsrf = (value: string) => { csrf = value; };
export let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-CSRF-Token'] = csrf;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const response = await fetch(`/api${path}`, { method, headers, body: payload });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    const detail = data?.detail;
    const message = typeof detail === 'string' ? detail
      : Array.isArray(detail) ? detail.map((d) => `${d.loc?.at(-1)}: ${d.msg}`).join('; ')
      : detail?.message ?? `Request failed (${response.status})`;
    throw new ApiError(response.status, detail?.code ?? 'error', message);
  }
  return data as T;
}

// crypto.randomUUID is unavailable on plain-HTTP LAN addresses.
export const requestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
