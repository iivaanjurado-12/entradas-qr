/** Error que ha contestado el servidor. Los demás son cortes de conexión. */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Llamada JSON desde el navegador. Lanza un Error con el mensaje del servidor. */
export async function api<T = Record<string, unknown>>(url: string, body?: unknown, method = 'POST', timeout = 70_000) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeout),
  });
  // Una wifi con página de inicio de sesión responde "bien" pero con otra cosa: cuenta como sin conexión.
  const data = await res.json().catch(() => { throw new Error('Respuesta no válida del servidor'); });
  if (res.status === 401 && !url.endsWith('/login')) {
    location.href = `/login${location.pathname.startsWith('/panel') ? '?a=panel' : ''}`;
  }
  if (!res.ok) throw new ApiError(data.error ?? 'Error del servidor', res.status);
  return data as T;
}
export const hour = (d: string) =>
  new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** "Ana, Luis y 3 más": para que se vea a quién afecta una acción en grupo. */
export function nameList(names: string[]) {
  const shown = names.length > 6 ? names.slice(0, 5) : names;
  const rest = names.length - shown.length;
  return rest ? `${shown.join(', ')} y ${rest} más` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} y ${shown.at(-1)}` : (shown[0] ?? '');
}
