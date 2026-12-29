import { route, UserError } from '@/lib/api';
import { q } from '@/lib/db';
import { getParty } from '@/lib/events';
import { newToken } from '@/lib/people';

export type Promoter = { id: number; name: string; token: string; active: boolean; quota: number | null; type_id: number | null; signed: number; waiting: number; approved: number; inside: number };
type Body = { eventId: number; id?: number; name?: string; quota?: number | null; typeId?: number | null; active?: boolean; signup?: boolean; copyFrom?: number };

const partyOf = async (id: number) => {
  const party = await getParty(id);
  if (!party) throw new UserError('Esa fiesta ya no existe', 404);
  return party;
};

export const GET = route('owner', async (_b, _w, req) => {
  const party = await partyOf(Number(new URL(req.url).searchParams.get('event')));
  const promoters = (await q<Promoter>(
    `SELECT p.id, p.name, p.token, p.active, p.quota, p.type_id, count(a.id)::int AS signed,
       count(a.id) FILTER (WHERE a.status = 'pending')::int AS waiting,
       count(a.id) FILTER (WHERE a.status = 'approved')::int AS approved,
       count(a.id) FILTER (WHERE a.used_at IS NOT NULL)::int AS inside
     FROM promoters p LEFT JOIN attendees a ON a.promoter_id = p.id WHERE p.event_id = $1
     GROUP BY p.id ORDER BY p.active DESC, p.name, p.id`,
    [party.id],
  )).rows;
  const others = (await q(
    `SELECT e.id, e.name, count(p.id)::int AS n FROM events e JOIN promoters p ON p.event_id = e.id AND p.active
     WHERE e.id <> $1 GROUP BY e.id ORDER BY e.starts_at DESC NULLS LAST LIMIT 20`,
    [party.id],
  )).rows;
  return { signup: party.signup, promoters, others };
});

export const POST = route<Body>('owner', async (b) => {
  const party = await partyOf(Number(b.eventId));
  if (typeof b.signup === 'boolean') {
    await q('UPDATE events SET signup = $2 WHERE id = $1', [party.id, b.signup]);
    return { ok: true };
  }
  // Traer los RRPP de otra fiesta: mismos nombres y máximos, con enlaces nuevos.
  if (b.copyFrom) {
    const names = (await q<{ name: string; quota: number | null }>(
      `SELECT DISTINCT ON (lower(name)) name, quota FROM promoters p WHERE event_id = $1 AND active
         AND NOT EXISTS (SELECT 1 FROM promoters x WHERE x.event_id = $2 AND lower(x.name) = lower(p.name))`,
      [Number(b.copyFrom), party.id],
    )).rows;
    for (const n of names) {
      await q('INSERT INTO promoters (event_id, name, token, quota, type_id) VALUES ($1, $2, $3, $4, $5)', [party.id, n.name, newToken().slice(0, 12), n.quota, party.types[0]?.id ?? null]);
    }
    return { ok: true };
  }
  if (b.id && typeof b.active === 'boolean') {
    await q('UPDATE promoters SET active = $3 WHERE id = $1 AND event_id = $2', [Number(b.id), party.id, b.active]);
    return { ok: true };
  }
  const name = String(b.name ?? '').trim().slice(0, 40);
  const quota = b.quota ? Number(b.quota) : null;
  const typeId = b.typeId ?? party.types[0]?.id ?? null;
  if (!name) throw new UserError('Ponle un nombre');
  if (quota !== null && (!Number.isInteger(quota) || quota < 1 || quota > 10_000)) throw new UserError('El máximo tiene que ser un número a partir de 1');
  if (typeId !== null && !party.types.some((t) => t.id === typeId)) throw new UserError('Ese tipo de entrada ya no existe');
  if (b.id) await q('UPDATE promoters SET name = $3, quota = $4, type_id = $5 WHERE id = $1 AND event_id = $2', [Number(b.id), party.id, name, quota, typeId]);
  else await q('INSERT INTO promoters (event_id, name, token, quota, type_id) VALUES ($1, $2, $3, $4, $5)', [party.id, name, newToken().slice(0, 12), quota, typeId]);
  return { ok: true };
});

/** Quitar a un RRPP. Si trajo gente se guarda para no perder sus números; su enlace deja de funcionar igual. */
export const DELETE = route<{ id: number }>('owner', async (b) => {
  const id = Number(b.id);
  const { rowCount } = await q('DELETE FROM promoters p WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM attendees WHERE promoter_id = p.id)', [id]);
  if (!rowCount) await q('UPDATE promoters SET active = FALSE WHERE id = $1', [id]);
});
