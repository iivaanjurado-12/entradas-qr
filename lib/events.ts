import { q } from './db';
import type { TicketType } from './types';

export type Party = {
  id: number; name: string; place: string; message: string; color: string; poster_v: number; has_poster: boolean;
  starts: string | null; ends: string | null; open: boolean; past: boolean; total: number; inside: number; pending: number;
  types: TicketType[];
  /** Si se puede apuntar gente con los enlaces de RRPP, y cuántas personas esperan aprobación. */
  signup: boolean; review: number;
  /** Avisos de la puerta sin ver, y personas con el pago pendiente. */
  alerts: number; unpaid: number;
};

/** La puerta abre 6 horas antes del inicio (por si se escanea en prueba de acceso) y cierra a la hora de fin. */
export const OPEN = `now() BETWEEN e.starts_at - interval '6 hours' AND e.ends_at`;
const local = (c: string) => `to_char(${c} AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI')`;

const SELECT = `
  SELECT e.id, e.name, e.place, e.message, e.color, e.poster_v, e.signup, e.poster IS NOT NULL AS has_poster,
    ${local('e.starts_at')} AS starts, ${local('e.ends_at')} AS ends,
    COALESCE(${OPEN}, FALSE) AS open, COALESCE(e.ends_at < now(), FALSE) AS past,
    count(a.id) FILTER (WHERE NOT a.cancelled AND a.status = 'approved')::int AS total,
    count(a.id) FILTER (WHERE a.used_at IS NOT NULL)::int AS inside,
    count(a.id) FILTER (WHERE NOT a.cancelled AND a.status = 'approved' AND a.sent_at IS NULL)::int AS pending,
    count(a.id) FILTER (WHERE a.status = 'pending')::int AS review,
    (SELECT count(*) FROM alerts x WHERE x.event_id = e.id)::int AS alerts,
    (SELECT count(*) FROM attendees x JOIN ticket_types t ON t.id = x.type_id WHERE x.event_id = e.id AND NOT x.cancelled AND x.status = 'approved' AND x.paid_at IS NULL AND t.kind = 'paid' AND t.price > 0)::int AS unpaid,
    COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color, 'drinks', t.drinks, 'kind', t.kind, 'price', t.price,
        'total', (SELECT count(*) FROM attendees x WHERE x.type_id = t.id AND NOT x.cancelled AND x.status = 'approved'),
        'inside', (SELECT count(*) FROM attendees x WHERE x.type_id = t.id AND x.used_at IS NOT NULL)) ORDER BY t.pos, t.id)
      FROM ticket_types t WHERE t.event_id = e.id), '[]') AS types
  FROM events e LEFT JOIN attendees a ON a.event_id = e.id`;

export const listParties = async () => (await q<Party>(`${SELECT} GROUP BY e.id ORDER BY e.starts_at NULLS FIRST, e.id`)).rows;
export const getParty = async (id: number) =>
  Number.isInteger(id) ? (await q<Party>(`${SELECT} WHERE e.id = $1 GROUP BY e.id`, [id])).rows[0] : undefined;
