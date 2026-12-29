import { route, UserError } from '@/lib/api';
import { hashKey } from '@/lib/auth';
import { q } from '@/lib/db';
import { getParty } from '@/lib/events';
import { newToken } from '@/lib/people';

export type Promoter = { id: number; name: string; token: string; active: boolean; quota: number | null; type_id: number | null; access_id: number | null; panel: boolean; seen: string | null; signed: number; waiting: number; approved: number; inside: number };
type Body = { eventId: number; id?: number; name?: string; quota?: number | null; typeId?: number | null; active?: boolean; signup?: boolean; copyFrom?: number; accessId?: number | null; panel?: boolean };

const partyOf = async (id: number) => {
  const party = await getParty(id);
  if (!party) throw new UserError('Esa fiesta ya no existe', 404);
  return party;
};

export const GET = route('owner', async (_b, _w, req) => {
  const party = await partyOf(Number(new URL(req.url).searchParams.get('event')));
  const promoters = (await q<Promoter>(
    `SELECT p.id, p.name, p.token, p.active, p.quota, p.type_id, p.access_id, COALESCE(x.active, FALSE) AS panel, x.last_seen AS seen, count(a.id)::int AS signed,
       count(a.id) FILTER (WHERE a.status = 'pending')::int AS waiting,
       count(a.id) FILTER (WHERE a.status = 'approved')::int AS approved,
       count(a.id) FILTER (WHERE a.used_at IS NOT NULL)::int AS inside
     FROM promoters p LEFT JOIN attendees a ON a.promoter_id = p.id LEFT JOIN accesses x ON x.id = p.access_id WHERE p.event_id = $1
     GROUP BY p.id, x.id ORDER BY p.active DESC, p.name, p.id`,
    [party.id],
  )).rows;
  const others = (await q(
    `SELECT e.id, e.name, count(p.id)::int AS n FROM events e JOIN promoters p ON p.event_id = e.id AND p.active
     WHERE e.id <> $1 GROUP BY e.id ORDER BY e.starts_at DESC NULLS LAST LIMIT 20`,
    [party.id],
  )).rows;
  // RRPP con panel que aún no están en esta fiesta.
  const known = (await q(
    `SELECT id, name FROM accesses a WHERE active AND 'promote' = ANY (perms)
       AND NOT EXISTS (SELECT 1 FROM promoters p WHERE p.event_id = $1 AND p.access_id = a.id) ORDER BY name`,
    [party.id],
  )).rows;
  return { signup: party.signup, promoters, others, known };
});

export const POST = route<Body>('owner', async (b) => {
  const party = await partyOf(Number(b.eventId));
  if (typeof b.signup === 'boolean') {
    await q('UPDATE events SET signup = $2 WHERE id = $1', [party.id, b.signup]);
    return { ok: true };
  }
  // Traer los RRPP de otra fiesta: mismos nombres, máximos y paneles, con enlaces públicos nuevos.
  if (b.copyFrom) {
    const names = (await q<{ name: string; quota: number | null; access_id: number | null }>(
      `SELECT DISTINCT ON (lower(name)) name, quota, access_id FROM promoters p WHERE event_id = $1 AND active
         AND NOT EXISTS (SELECT 1 FROM promoters x WHERE x.event_id = $2 AND (lower(x.name) = lower(p.name) OR x.access_id = p.access_id))`,
      [Number(b.copyFrom), party.id],
    )).rows;
    for (const n of names) {
      await q('INSERT INTO promoters (event_id, name, token, quota, type_id, access_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (event_id, access_id) DO NOTHING', [party.id, n.name, newToken().slice(0, 12), n.quota, party.types[0]?.id ?? null, n.access_id]);
    }
    return { ok: true };
  }
  if (b.id && typeof b.active === 'boolean') {
    await q('UPDATE promoters SET active = $3 WHERE id = $1 AND event_id = $2', [Number(b.id), party.id, b.active]);
    return { ok: true };
  }
  // Crear su panel, o cambiarle el enlace si ya lo tiene. La clave solo se ve ahora.
  if (b.id && b.panel) {
    const p = (await q<{ name: string; access_id: number | null }>('SELECT name, access_id FROM promoters WHERE id = $1 AND event_id = $2', [Number(b.id), party.id])).rows[0];
    if (!p) throw new UserError('Ese RRPP ya no existe', 404);
    const key = newToken().slice(0, 12);
    if (p.access_id) {
      await q(
        `UPDATE accesses SET key_hash = $2, key_v = key_v + 1, active = TRUE,
           perms = CASE WHEN 'promote' = ANY (perms) THEN perms ELSE perms || '{promote}'::text[] END WHERE id = $1`,
        [p.access_id, hashKey(key)],
      );
    } else {
      await q(
        `WITH a AS (INSERT INTO accesses (name, perms, events, key_hash) VALUES ($2, '{promote}', '{}', $3) RETURNING id)
         UPDATE promoters SET access_id = (SELECT id FROM a) WHERE id = $1`,
        [Number(b.id), p.name, hashKey(key)],
      );
    }
    return { key };
  }
  const known = b.accessId
    ? (await q<{ id: number; name: string }>(`SELECT id, name FROM accesses WHERE id = $1 AND active AND 'promote' = ANY (perms)`, [Number(b.accessId)])).rows[0]
    : null;
  if (b.accessId && !known) throw new UserError('Ese RRPP ya no tiene acceso');
  const name = known ? known.name : String(b.name ?? '').trim().slice(0, 40);
  const quota = b.quota ? Number(b.quota) : null;
  const typeId = b.typeId ?? party.types[0]?.id ?? null;
  if (!name) throw new UserError('Ponle un nombre');
  if (quota !== null && (!Number.isInteger(quota) || quota < 1 || quota > 10_000)) throw new UserError('El máximo tiene que ser un número a partir de 1');
  if (typeId !== null && !party.types.some((t) => t.id === typeId)) throw new UserError('Ese tipo de entrada ya no existe');
  if (b.id) await q('UPDATE promoters SET name = $3, quota = $4, type_id = $5 WHERE id = $1 AND event_id = $2', [Number(b.id), party.id, name, quota, typeId]);
  else await q('INSERT INTO promoters (event_id, name, token, quota, type_id, access_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (event_id, access_id) DO UPDATE SET active = TRUE', [party.id, name, newToken().slice(0, 12), quota, typeId, known?.id ?? null]);
  return { ok: true };
});

/** Quitar a un RRPP. Si trajo gente se guarda para no perder sus números; su enlace y su panel de esta fiesta dejan de funcionar igual. */
export const DELETE = route<{ id: number }>('owner', async (b) => {
  const id = Number(b.id);
  const { rowCount } = await q('DELETE FROM promoters p WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM attendees WHERE promoter_id = p.id)', [id]);
  if (!rowCount) await q('UPDATE promoters SET active = FALSE WHERE id = $1', [id]);
});
