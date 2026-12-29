import { route, UserError } from '@/lib/api';
import { checkPassword, openSession } from '@/lib/auth';
import { q } from '@/lib/db';

export const POST = route<{ role: string; password: string; door?: string }>(null, async (b, _s, req) => {
  const role = b.role === 'admin' ? 'admin' : 'door';
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?';
  await q(`DELETE FROM login_fails WHERE at < now() - interval '15 minutes'`);
  const { rows } = await q<{ n: number }>('SELECT count(*)::int AS n FROM login_fails WHERE ip = $1', [ip]);
  if (rows[0].n >= 10) throw new UserError('Demasiados intentos. Espera 15 minutos.', 429);
  if (!checkPassword(role, String(b.password ?? ''))) {
    await q('INSERT INTO login_fails (ip) VALUES ($1)', [ip]);
    throw new UserError(role === 'admin' ? 'Contraseña incorrecta' : 'PIN incorrecto', 401);
  }
  await openSession(role, String(b.door ?? '').trim().slice(0, 30) || (role === 'admin' ? 'Organización' : 'Puerta'));
});
