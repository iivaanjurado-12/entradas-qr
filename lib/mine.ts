import { q } from './db';
import { getParty } from './events';

/** Resumen de un RRPP en una fiesta. */
export type MyParty = {
  id: number; name: string; starts: string | null; ends: string | null; place: string; color: string; has_poster: boolean; poster_v: number; past: boolean; open: boolean;
  token: string; quota: number | null; signed: number; waiting: number; approved: number; inside: number;
};
export type MyGuest = { id: number; name: string; dni: string; status: 'pending' | 'approved' | 'rejected'; sent: boolean; inside: boolean; cancelled: boolean };

/** Fiestas en las que este acceso es RRPP. Fuera de estas no puede ver ni tocar nada. */
export async function myParties(accessId: number, eventId?: number): Promise<(MyParty & { promoterId: number })[]> {
  const { rows } = await q<{ promoterId: number; event_id: number; token: string; quota: number | null; signed: number; waiting: number; approved: number; inside: number }>(
    `SELECT p.id AS "promoterId", p.event_id, p.token, p.quota, count(a.id)::int AS signed,
       count(a.id) FILTER (WHERE a.status = 'pending')::int AS waiting,
       count(a.id) FILTER (WHERE a.status = 'approved' AND NOT a.cancelled)::int AS approved,
       count(a.id) FILTER (WHERE a.used_at IS NOT NULL)::int AS inside
     FROM promoters p JOIN events e ON e.id = p.event_id LEFT JOIN attendees a ON a.promoter_id = p.id
     WHERE p.access_id = $1 AND p.active AND ($2::int IS NULL OR p.event_id = $2)
     GROUP BY p.id, e.id ORDER BY e.starts_at NULLS LAST, e.id`,
    [accessId, eventId ?? null],
  );
  const out = [];
  for (const { event_id, ...mine } of rows) {
    const p = await getParty(event_id);
    if (p) out.push({ ...mine, id: p.id, name: p.name, starts: p.starts, ends: p.ends, place: p.place, color: p.color, has_poster: p.has_poster, poster_v: p.poster_v, past: p.past, open: p.signup && !p.past && !!p.starts });
  }
  return out;
}
