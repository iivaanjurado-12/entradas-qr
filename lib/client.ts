/** Llamada JSON desde el navegador. Lanza un Error con el mensaje del servidor. */
export async function api<T = Record<string, unknown>>(url: string, body?: unknown, method = 'POST', timeout = 70_000) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await res.json().catch(() => ({ error: 'Respuesta no válida del servidor' }));
  if (res.status === 401 && !url.endsWith('/login')) {
    location.href = `/login${location.pathname.startsWith('/panel') ? '?a=panel' : ''}`;
  }
  if (!res.ok) throw new Error(data.error ?? 'Error del servidor');
  return data as T;
}
export const hour = (d: string) =>
  new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
