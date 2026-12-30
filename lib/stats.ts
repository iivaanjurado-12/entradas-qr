import { q } from './db';
import { DUE } from './pay';
import { VISITS } from './registry';

const INSIDE = 'a.used_at IS NOT NULL';
const LISTED = `((a.status = 'approved' AND NOT a.cancelled) OR ${INSIDE})`;
const SLOT = 15 * 60_000;

export type Stats = {
  name: string; starts: string | null; ends: string | null; color: string; past: boolean;
  listed: number; inside: number; review: number;
  /** De los que entraron: cuántos venían por primera vez. */
  fresh: number;
  arrivals: { at: string; n: number }[];
  types: { name: string; color: string; listed: number; inside: number; drinks: number }[];
  promoters: { name: string; signed: number; approved: number; came: number }[];
  doors: { name: string; n: number }[];
  denied: { result: string; n: number }[];
  money: { total: number; count: number; pending: number; pendingCount: number; methods: { name: string; cents: number; n: number }[]; by: { name: string; cents: number; n: number }[] };
};

/** Primera fiesta a la que entró cada persona del registro. */
const FIRST = `SELECT person_id, min(starts_at) AS first FROM (${VISITS}) v WHERE entered_at IS NOT NULL GROUP BY person_id`;

export async function partyStats(id: number): Promise<Stats | null> {
  const head = (await q<Stats>(
    `SELECT e.name, e.color, to_char(e.starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts, to_char(e.ends_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS ends,
       COALESCE(e.ends_at < now(), FALSE) AS past,
       count(a.id) FILTER (WHERE ${LISTED})::int AS listed, count(a.id) FILTER (WHERE ${INSIDE})::int AS inside, count(a.id) FILTER (WHERE a.status = 'pending')::int AS review,
       count(a.id) FILTER (WHERE ${INSIDE} AND (f.first IS NULL OR f.first >= e.starts_at))::int AS fresh
     FROM events e LEFT JOIN attendees a ON a.event_id = e.id LEFT JOIN (${FIRST}) f ON f.person_id = a.person_id WHERE e.id = $1 GROUP BY e.id`, [id],
  )).rows[0];
  if (!head) return null;
  const rows = async <T extends object>(sql: string) => (await q<T & Record<string, unknown>>(sql, [id])).rows as T[];

  const slots = await rows<{ slot: number; n: number }>(
    `SELECT (floor(extract(epoch FROM a.used_at) / 900) * 900000)::float8 AS slot, count(*)::int AS n FROM attendees a WHERE a.event_id = $1 AND ${INSIDE} GROUP BY 1 ORDER BY 1`);
  // Los cuartos de hora sin nadie también cuentan, salvo que haya entradas sueltas muy separadas.
  const filled: { slot: number; n: number }[] = [];
  for (const s of slots) {
    const last = filled.at(-1);
    if (last && (s.slot - last.slot) / SLOT <= 40) for (let t = last.slot + SLOT; t < s.slot; t += SLOT) filled.push({ slot: t, n: 0 });
    filled.push(s);
  }
  const types = await rows<Stats['types'][number]>(
    `SELECT t.name, t.color, count(a.id) FILTER (WHERE ${LISTED})::int AS listed, count(a.id) FILTER (WHERE ${INSIDE})::int AS inside, (count(a.id) FILTER (WHERE ${INSIDE}) * t.drinks)::int AS drinks
     FROM ticket_types t LEFT JOIN attendees a ON a.type_id = t.id WHERE t.event_id = $1 GROUP BY t.id ORDER BY t.pos, t.id`);
  const promoters = await rows<Stats['promoters'][number]>(
    `SELECT p.name, count(a.id)::int AS signed, count(a.id) FILTER (WHERE a.status = 'approved' AND NOT a.cancelled)::int AS approved, count(a.id) FILTER (WHERE ${INSIDE})::int AS came
     FROM promoters p LEFT JOIN attendees a ON a.promoter_id = p.id WHERE p.event_id = $1 GROUP BY p.id ORDER BY came DESC, signed DESC, p.name`);
  const doors = await rows<Stats['doors'][number]>(`SELECT COALESCE(a.used_door, 'Sin nombre') AS name, count(*)::int AS n FROM attendees a WHERE a.event_id = $1 AND ${INSIDE} GROUP BY 1 ORDER BY 2 DESC, 1`);
  const denied = await rows<Stats['denied'][number]>(`SELECT result, count(*)::int AS n FROM scans WHERE event_id = $1 AND result NOT IN ('valid', 'double') GROUP BY 1 ORDER BY 2 DESC, 1`);
  const methods = await rows<{ name: string; cents: number; n: number }>(`SELECT method AS name, sum(cents)::int AS cents, count(*)::int AS n FROM payments WHERE event_id = $1 AND voided_at IS NULL GROUP BY 1 ORDER BY 2 DESC`);
  const by = await rows<{ name: string; cents: number; n: number }>(`SELECT by_name AS name, sum(cents)::int AS cents, count(*)::int AS n FROM payments WHERE event_id = $1 AND voided_at IS NULL GROUP BY 1 ORDER BY 2 DESC`);
  const due = (await rows<{ cents: number; n: number }>(
    `SELECT COALESCE(sum(t.price), 0)::int AS cents, count(*)::int AS n FROM attendees a JOIN ticket_types t ON t.id = a.type_id WHERE a.event_id = $1 AND ${LISTED} AND ${DUE}`))[0];
  const sum = (k: 'cents' | 'n') => methods.reduce((s, m) => s + m[k], 0);
  return {
    ...head,
    arrivals: filled.map((s) => ({ at: new Date(s.slot).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }), n: s.n })),
    types, promoters, doors, denied,
    money: { total: sum('cents'), count: sum('n'), pending: due.cents, pendingCount: due.n, methods, by },
  };
}

/** id: fiesta que existe. summary: borrada, con su resumen. Ninguno: borrada antes de guardar resúmenes, solo queda la asistencia. */
export type Row = { id: number | null; summary: number | null; name: string; starts: string | null; listed: number; inside: number; fresh: number; cents: number | null; upcoming: boolean };

export async function overview() {
  const rows = (await q<Row>(
    `WITH f AS (${FIRST}), x AS (
       SELECT e.id, NULL::int AS summary, e.name, e.starts_at, count(a.id) FILTER (WHERE ${LISTED})::int AS listed, count(a.id) FILTER (WHERE ${INSIDE})::int AS inside,
         count(a.id) FILTER (WHERE ${INSIDE} AND (f.first IS NULL OR f.first >= e.starts_at))::int AS fresh,
         (SELECT COALESCE(sum(cents), 0) FROM payments y WHERE y.event_id = e.id AND y.voided_at IS NULL)::int AS cents,
         COALESCE(e.starts_at > now(), TRUE) AND count(a.used_at) = 0 AS upcoming
       FROM events e LEFT JOIN attendees a ON a.event_id = e.id LEFT JOIN f ON f.person_id = a.person_id GROUP BY e.id
       UNION ALL
       SELECT NULL, s.id, s.name, s.starts_at, (s.data->>'listed')::int, (s.data->>'inside')::int, (s.data->>'fresh')::int, (s.data->'money'->>'total')::int, FALSE FROM summaries s
       UNION ALL
       SELECT NULL, NULL, h.party, h.starts_at, count(*)::int, count(h.entered_at)::int, count(h.entered_at) FILTER (WHERE f.first >= h.starts_at)::int, NULL, FALSE
       FROM history h LEFT JOIN f ON f.person_id = h.person_id WHERE h.summary_id IS NULL GROUP BY h.party, h.starts_at
     )
     SELECT id, summary, name, to_char(starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts, listed, inside, fresh, cents, upcoming
     FROM x WHERE id IS NOT NULL OR listed > 0 ORDER BY starts_at DESC NULLS LAST, name`,
  )).rows;
  const loyal = (await q<{ name: string; times: number }>(
    `SELECT p.name, count(*)::int AS times FROM (${VISITS}) v JOIN people p ON p.id = v.person_id WHERE v.entered_at IS NOT NULL
     GROUP BY p.id HAVING count(*) > 1 ORDER BY 2 DESC, p.name LIMIT 10`,
  )).rows;
  const all = (await q<{ people: number; back: number }>(
    `SELECT count(*)::int AS people, count(*) FILTER (WHERE n > 1)::int AS back FROM (SELECT count(*) AS n FROM (${VISITS}) v WHERE entered_at IS NOT NULL AND person_id IS NOT NULL GROUP BY person_id) z`,
  )).rows[0];
  return { rows, loyal, ...all };
}

export const savedStats = async (id: number) => (await q<{ data: Stats }>('SELECT data FROM summaries WHERE id = $1', [id])).rows[0]?.data ?? null;
