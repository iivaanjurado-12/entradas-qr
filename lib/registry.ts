import { q } from './db';

/**
 * Pasa al registro a la gente aprobada de una fiesta. Si ya estaba, se queda con el nombre y correo más recientes,
 * salvo los de quien se apuntó con un enlace: nadie de fuera puede cambiar los datos de tu registro.
 */
export async function syncPeople(eventId: number) {
  const rows = `SELECT dni, name, email FROM attendees WHERE event_id = $1 AND person_id IS NULL AND status = 'approved'`;
  await q(
    `INSERT INTO people (dni, name, email) ${rows} AND promoter_id IS NULL
     ON CONFLICT (dni) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email`,
    [eventId],
  );
  await q(`INSERT INTO people (dni, name, email) ${rows} ON CONFLICT (dni) DO NOTHING`, [eventId]);
  await q(
    `UPDATE attendees a SET person_id = p.id FROM people p
     WHERE p.dni = a.dni AND a.person_id IS NULL AND a.status = 'approved' AND a.event_id = $1`,
    [eventId],
  );
}

/** Tras corregir a alguien en una fiesta, corrige también su ficha del registro. */
export async function movePerson(attendeeId: number) {
  const a = (await q<{ person_id: number | null; event_id: number; dni: string; name: string; email: string; status: string }>(
    'SELECT status, person_id, event_id, dni, name, email FROM attendees WHERE id = $1', [attendeeId],
  )).rows[0];
  if (!a || a.status !== 'approved') return;
  // DNI corregido: la ficha cambia de DNI si solo se usaba aquí y el nuevo no existe ya.
  await q(
    `UPDATE people p SET dni = $2 WHERE p.id = $1 AND p.dni <> $2
       AND NOT EXISTS (SELECT 1 FROM people WHERE dni = $2)
       AND NOT EXISTS (SELECT 1 FROM attendees WHERE person_id = $1 AND id <> $3)
       AND NOT EXISTS (SELECT 1 FROM history WHERE person_id = $1)`,
    [a.person_id, a.dni, attendeeId],
  );
  await q('UPDATE attendees SET person_id = NULL WHERE id = $1', [attendeeId]);
  await syncPeople(a.event_id);
  // Ficha con el DNI equivocado que se ha quedado sin nada.
  await q(
    `DELETE FROM people p WHERE p.id = $1 AND p.dni <> $2
       AND NOT EXISTS (SELECT 1 FROM attendees WHERE person_id = $1) AND NOT EXISTS (SELECT 1 FROM history WHERE person_id = $1)`,
    [a.person_id, a.dni],
  );
}

export type Known = { id: number; name: string; dni: string; email: string; created_at: string; parties: number; entered: number; last: string | null; tickets: Ticket[] };
/** Entrada de una persona en una fiesta que sigue existiendo. */
export type Ticket = { id: number; event: number; sent: boolean; error: string | null; used: string | null; cancelled: boolean; type: string | null; reviewed_by: string | null };
export type Visit = { party: string; starts: string | null; entered_at: string | null; deleted: boolean; type: string | null; reviewed_by: string | null };

export const VISITS = `
  SELECT a.person_id, e.name AS party, e.starts_at, a.used_at AS entered_at, FALSE AS deleted, t.name AS type, a.reviewed_by
    FROM attendees a JOIN events e ON e.id = a.event_id LEFT JOIN ticket_types t ON t.id = a.type_id WHERE NOT a.cancelled OR a.used_at IS NOT NULL
  UNION ALL
  SELECT person_id, party, starts_at, entered_at, TRUE, type, reviewed_by FROM history`;

export const listPeople = async () =>
  (await q<Known>(
    `SELECT p.id, p.name, p.dni, p.email, p.created_at, count(v.person_id)::int AS parties, count(v.entered_at)::int AS entered,
       (array_agg(v.party ORDER BY v.starts_at DESC NULLS LAST) FILTER (WHERE v.party IS NOT NULL))[1] AS last,
       COALESCE((SELECT json_agg(json_build_object('id', a.id, 'event', a.event_id, 'sent', a.sent_at IS NOT NULL, 'error', a.send_error,
         'used', a.used_at, 'cancelled', a.cancelled, 'type', t.name, 'reviewed_by', a.reviewed_by)) FROM attendees a LEFT JOIN ticket_types t ON t.id = a.type_id WHERE a.person_id = p.id), '[]') AS tickets
     FROM people p LEFT JOIN (${VISITS}) v ON v.person_id = p.id GROUP BY p.id ORDER BY p.name, p.id`,
  )).rows;

export const visitsOf = async (id: number) =>
  (await q<Visit>(
    `SELECT party, to_char(starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts, entered_at, deleted, type, reviewed_by
     FROM (${VISITS}) v WHERE person_id = $1 ORDER BY starts_at DESC NULLS LAST`,
    [id],
  )).rows;

/**
 * Cambia los datos de una persona en el registro y en todas sus fiestas, en una sola operación.
 * Si cambia el correo, sus QR sin usar de fiestas que no han pasado se renuevan: el antiguo pudo llegarle a otro.
 */
export async function updatePerson(id: number, name: string, dni: string, email: string, newToken: () => string) {
  const ids = (await q<{ id: number }>('SELECT id FROM attendees WHERE person_id = $1', [id])).rows.map((r) => r.id);
  await q(
    `WITH person AS (UPDATE people SET name = $2, dni = $3, email = $4 WHERE id = $1),
       fresh AS (
         SELECT a.id, x.token, (a.email <> $4 AND a.used_at IS NULL AND COALESCE(e.ends_at > now(), TRUE)) AS renew
         FROM unnest($5::int[], $6::text[]) AS x(id, token) JOIN attendees a ON a.id = x.id JOIN events e ON e.id = a.event_id
       )
     UPDATE attendees a SET name = $2, dni = $3, email = $4,
       token      = CASE WHEN f.renew THEN f.token ELSE a.token END,
       sent_at    = CASE WHEN f.renew THEN NULL ELSE a.sent_at END,
       send_error = CASE WHEN f.renew THEN NULL ELSE a.send_error END
     FROM fresh f WHERE a.id = f.id AND a.person_id = $1`,
    [id, name, dni, email, ids, ids.map(newToken)],
  );
}
