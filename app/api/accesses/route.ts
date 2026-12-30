import { route, UserError } from '@/lib/api';
import { hashKey } from '@/lib/auth';
import { q } from '@/lib/db';
import { listParties } from '@/lib/events';
import { newToken } from '@/lib/people';
import { complete, type Perm } from '@/lib/perms';

export type AccessRow = { id: number; name: string; perms: Perm[]; events: number[] | null; active: boolean; last_seen: string | null; valid: number; denied: number; approved: number; rejected: number };
type Body = { id?: number; name?: string; perms?: string[]; events?: number[] | null; active?: boolean; renew?: boolean };

export const GET = route('owner', async () => ({
  accesses: (await q<AccessRow>(
    `SELECT a.id, a.name, a.perms, a.events, a.active, a.last_seen,
       count(s.id) FILTER (WHERE s.result = 'valid')::int AS valid, count(s.id) FILTER (WHERE s.result NOT IN ('valid', 'rejected', 'double'))::int AS denied,
       (SELECT count(*) FROM attendees x WHERE x.reviewed_access = a.id AND x.status = 'approved')::int AS approved,
       (SELECT count(*) FROM attendees x WHERE x.reviewed_access = a.id AND x.status = 'rejected')::int AS rejected
     FROM accesses a LEFT JOIN scans s ON s.access_id = a.id GROUP BY a.id ORDER BY a.active DESC, a.name, a.id`,
  )).rows,
  parties: (await listParties()).map((p) => ({ id: p.id, name: p.name, starts: p.starts, past: p.past })),
}));

/** Crea o cambia un acceso. La clave solo se devuelve al crearla o renovarla: después no se puede volver a ver. */
export const POST = route<Body>('owner', async (b) => {
  const key = !b.id || b.renew ? newToken().slice(0, 12) : null;
  if (b.id && b.renew) {
    const r = await q('UPDATE accesses SET key_hash = $2, key_v = key_v + 1, active = TRUE WHERE id = $1', [Number(b.id), hashKey(key!)]);
    if (!r.rowCount) throw new UserError('Ese acceso ya no existe', 404);
    return { key };
  }
  if (b.id && typeof b.active === 'boolean') {
    await q('UPDATE accesses SET active = $2 WHERE id = $1', [Number(b.id), b.active]);
    return { ok: true };
  }
  const name = String(b.name ?? '').trim().slice(0, 40);
  const perms = complete(Array.isArray(b.perms) ? b.perms : []);
  const events = Array.isArray(b.events) ? b.events.map(Number).filter(Number.isInteger) : null;
  if (!name) throw new UserError('Ponle un nombre');
  if (!perms.includes('scan') && !perms.includes('view') && !perms.includes('promote')) throw new UserError('Dale al menos permiso para validar entradas, ver listas o traer gente');
  // A un RRPP sin más permisos no hacen falta fiestas: se le asignan en el RRPP de cada una.
  if (events && !events.length && perms.some((p) => p !== 'promote')) throw new UserError('Elige al menos una fiesta');
  if (b.id) await q('UPDATE accesses SET name = $2, perms = $3, events = $4 WHERE id = $1', [Number(b.id), name, perms, events]);
  else await q('INSERT INTO accesses (name, perms, events, key_hash) VALUES ($1, $2, $3, $4)', [name, perms, events, hashKey(key!)]);
  return { key };
});

export const DELETE = route<{ id: number }>('owner', async (b) => {
  await q('DELETE FROM accesses WHERE id = $1', [Number(b.id)]);
});
