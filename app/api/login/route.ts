import { route, UserError } from '@/lib/api';
import { checkOwner, openOwner, openWithKey } from '@/lib/auth';
import { q } from '@/lib/db';

/** password: el superusuario. key: un acceso creado desde el panel. */
export const POST = route<{ password?: string; key?: string }>(null, async (b, _w, req) => {
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?';
  await q(`DELETE FROM login_fails WHERE at < now() - interval '15 minutes'`);
  const { rows } = await q<{ n: number }>('SELECT count(*)::int AS n FROM login_fails WHERE ip = $1', [ip]);
  if (rows[0].n >= 10) throw new UserError('Demasiados intentos. Espera 15 minutos.', 429);
  const owner = typeof b.password === 'string';
  if (owner && checkOwner(b.password!)) await openOwner();
  else if (owner || !(await openWithKey(String(b.key ?? '')))) {
    await q('INSERT INTO login_fails (ip) VALUES ($1)', [ip]);
    throw new UserError(owner ? 'Contraseña incorrecta' : 'Esa clave no vale. Pide un enlace nuevo a la organización.', 401);
  }
});
