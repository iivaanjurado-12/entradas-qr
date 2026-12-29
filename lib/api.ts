import { getSession, type Role, type Session } from './auth';

export class UserError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Envuelve una ruta: comprueba origen y sesión, y convierte los errores en JSON. */
export function route<B = Record<string, unknown>>(
  need: Role | null,
  fn: (body: B, session: Session, req: Request) => Promise<unknown>,
) {
  return async (req: Request) => {
    try {
      const origin = req.headers.get('origin');
      if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.get('host')) {
        throw new UserError('Origen no permitido', 403);
      }
      const session = need ? await getSession(need) : null;
      if (need && !session) throw new UserError('Sesión caducada', 401);
      const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const out = await fn(body as B, session as Session, req);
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
