import { q } from './db';

export type Party = {
  id: number; name: string; place: string; message: string; color: string; poster_v: number; has_poster: boolean;
  starts: string | null; ends: string | null; open: boolean; past: boolean; total: number; inside: number; pending: number;
};

/** La puerta abre 6 horas antes del inicio (por si se escanea en prueba de acceso) y cierra a la hora de fin. */
export const OPEN = `now() BETWEEN e.starts_at - interval '6 hours' AND e.ends_at`;
const local = (c: string) => `to_char(${c} AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI')`;

const SELECT = `
  SELECT e.id, e.name, e.place, e.message, e.color, e.poster_v, e.poster IS NOT NULL AS has_poster,
    ${local('e.starts_at')} AS starts, ${local('e.ends_at')} AS ends,
    COALESCE(${OPEN}, FALSE) AS open, COALESCE(e.ends_at < now(), FALSE) AS past,
    count(a.id) FILTER (WHERE NOT a.cancelled)::int AS total,
    count(a.id) FILTER (WHERE a.used_at IS NOT NULL)::int AS inside,
    count(a.id) FILTER (WHERE NOT a.cancelled AND a.sent_at IS NULL)::int AS pending
  FROM events e LEFT JOIN attendees a ON a.event_id = e.id`;

export const listParties = async () => (await q<Party>(`${SELECT} GROUP BY e.id ORDER BY e.starts_at NULLS FIRST, e.id`)).rows;
export const getParty = async (id: number) =>
  Number.isInteger(id) ? (await q<Party>(`${SELECT} WHERE e.id = $1 GROUP BY e.id`, [id])).rows[0] : undefined;
