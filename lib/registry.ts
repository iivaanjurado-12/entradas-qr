import { q } from './db';

/** Pasa al registro a la gente nueva de una fiesta. Si ya estaba, se queda con el nombre y correo más recientes. */
export async function syncPeople(eventId: number) {
  await q(
    `INSERT INTO people (dni, name, email) SELECT dni, name, email FROM attendees WHERE event_id = $1 AND person_id IS NULL
     ON CONFLICT (dni) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email`,
    [eventId],
  );
  await q('UPDATE attendees a SET person_id = p.id FROM people p WHERE p.dni = a.dni AND a.person_id IS NULL AND a.event_id = $1', [eventId]);
}

/** Tras corregir a alguien en una fiesta, corrige también su ficha del registro. */
export async function movePerson(attendeeId: number) {
  const a = (await q<{ person_id: number | null; event_id: number; dni: string; name: string; email: string }>(
    'SELECT person_id, event_id, dni, name, email FROM attendees WHERE id = $1', [attendeeId],
  )).rows[0];
  if (!a) return;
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

export type Known = { id: number; name: string; dni: string; email: string; created_at: string; parties: number; entered: number; last: string | null };
export type Visit = { party: string; starts: string | null; entered_at: string | null; deleted: boolean };

const VISITS = `
  SELECT a.person_id, e.name AS party, e.starts_at, a.used_at AS entered_at, FALSE AS deleted
    FROM attendees a JOIN events e ON e.id = a.event_id WHERE NOT a.cancelled OR a.used_at IS NOT NULL
  UNION ALL
  SELECT person_id, party, starts_at, entered_at, TRUE FROM history`;

export const listPeople = async () =>
  (await q<Known>(
    `SELECT p.id, p.name, p.dni, p.email, p.created_at, count(v.person_id)::int AS parties, count(v.entered_at)::int AS entered,
       (array_agg(v.party ORDER BY v.starts_at DESC NULLS LAST) FILTER (WHERE v.party IS NOT NULL))[1] AS last
     FROM people p LEFT JOIN (${VISITS}) v ON v.person_id = p.id GROUP BY p.id ORDER BY p.name, p.id`,
  )).rows;

export const visitsOf = async (id: number) =>
  (await q<Visit>(
    `SELECT party, to_char(starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts, entered_at, deleted
     FROM (${VISITS}) v WHERE person_id = $1 ORDER BY starts_at DESC NULLS LAST`,
    [id],
  )).rows;
