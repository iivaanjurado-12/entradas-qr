import { getAccess, type Access } from './auth';
import { can, type Perm } from './perms';

export class UserError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * Envuelve una ruta: comprueba origen, sesión y permiso, y convierte los errores en JSON.
 * need: 'owner' solo superusuario, un permiso concreto, 'any' cualquiera que haya entrado, null pública.
 */
export function route<B = Record<string, unknown>>(
  need: Perm | 'owner' | 'any' | null,
  fn: (body: B, who: Access, req: Request) => Promise<unknown>,
) {
  return async (req: Request) => {
    try {
      const origin = req.headers.get('origin');
      if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.get('host')) {
        throw new UserError('Origen no permitido', 403);
      }
      const who = need ? await getAccess() : null;
      if (need && !who) throw new UserError('Sesión caducada', 401);
      if (who && need !== 'any' && !(need === 'owner' ? who.owner : can(who, need!))) throw new UserError('No tienes permiso para esto', 403);
      const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const out = await fn(body as B, who as Access, req);
      return out instanceof Response
        ? out
        : Response.json(out ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
      if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      const msg = e instanceof Error && e.message.startsWith('Falta la variable') ? e.message : 'Error del servidor';
      return Response.json({ error: msg }, { status: 500 });
    }
  };
}

/** Lista de identificadores que llega del navegador. */
export function toIds(v: unknown) {
  const ids = Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31) : [];
  if (!ids.length) throw new UserError('No has elegido a nadie');
  return ids.slice(0, 5000);
}
