import { route } from '@/lib/api';
import { cleanDni } from '@/lib/people';
import { q } from '@/lib/db';
import { OPEN } from '@/lib/events';
import { DUE } from '@/lib/pay';
import { can, maskDni } from '@/lib/perms';

/** Busca en las fiestas que no han pasado; primero las de hoy. */
export const POST = route<{ text: string }>('search', async (b, who) => {
  const text = String(b.text ?? '').trim().slice(0, 80);
  if (text.length < 3) return { people: [] };
  const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await q(
    `SELECT a.id, a.name, a.dni, a.used_at AS "usedAt", a.cancelled, e.name AS party, t.name AS type, t.color AS "typeColor", CASE WHEN ${DUE} THEN t.price END AS due, COALESCE(${OPEN}, FALSE) AS open,
       to_char(e.starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts
     FROM attendees a JOIN events e ON e.id = a.event_id LEFT JOIN ticket_types t ON t.id = a.type_id
     WHERE a.status = 'approved' AND COALESCE(e.ends_at > now(), TRUE) AND ($4::int[] IS NULL OR e.id = ANY($4)) AND (a.name ILIKE $1 OR ($2 <> '' AND a.dni LIKE $3))
     ORDER BY COALESCE(${OPEN}, FALSE) DESC, e.starts_at, a.name LIMIT 20`,
    [like(text), cleanDni(text), like(cleanDni(text)), who.events],
  );
  return { people: can(who, 'dni') ? rows : rows.map((r) => ({ ...r, dni: maskDni(r.dni) })) };
});
