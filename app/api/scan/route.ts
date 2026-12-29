import { route, UserError } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';
import { getParty, OPEN } from '@/lib/events';

type Body = { eventId: number; token?: string; id?: number; scanId: string; reject?: boolean };

const view = (a: Attendee) => ({ id: a.id, name: a.name, dni: a.dni, usedAt: a.used_at, usedDoor: a.used_door });
const log = (a: Attendee | undefined, eventId: number, result: string, door: string) =>
  q('INSERT INTO scans (attendee_id, event_id, result, door) SELECT $1, id, $3, $4 FROM events WHERE id = $2', [a?.id ?? null, eventId, result, door]);
const inside = async (eventId: number) =>
  (await q<{ n: number }>('SELECT count(*)::int AS n FROM attendees WHERE event_id = $1 AND used_at IS NOT NULL', [eventId])).rows[0].n;

export const POST = route<Body>('door', async (b, s) => {
  const scanId = String(b.scanId ?? '');
  const eventId = Number(b.eventId);
  if (scanId.length < 16 || scanId.length > 64 || !Number.isInteger(eventId)) throw new UserError('Petición incorrecta');

  // El DNI no coincide: se devuelve la entrada a su dueño. Solo puede quien acaba de escanearla.
  if (b.reject) {
    const r = await q<Attendee>(
      'UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL WHERE id = $1 AND used_scan = $2 RETURNING *',
      [Number(b.id), scanId],
    );
    if (r.rows[0]) await log(r.rows[0], eventId, 'rejected', s.door);
    return { ok: true, inside: await inside(eventId) };
  }

  const byToken = typeof b.token === 'string';
  const key = byToken ? b.token!.trim().toUpperCase().slice(0, 200) : Number(b.id);
  const where = byToken ? 'a.token = $1' : 'a.id = $1';

  // Comprobar y marcar es UNA sola operación. Si dos móviles escanean el mismo QR
  // a la vez, Postgres bloquea la fila y solo uno de los dos recibe el "válido".
  // Además la entrada tiene que ser de esta fiesta y la fiesta estar en fecha.
  const hit = await q<Attendee>(
    `UPDATE attendees a SET used_at = now(), used_door = $2, used_scan = $3 FROM events e
     WHERE ${where} AND a.event_id = $4 AND e.id = a.event_id AND ${OPEN}
       AND a.used_at IS NULL AND NOT a.cancelled RETURNING a.*`,
    [key, s.door, scanId, eventId],
  );
  if (hit.rows[0]) {
    await log(hit.rows[0], eventId, 'valid', s.door);
    return { result: 'valid', person: view(hit.rows[0]), inside: await inside(eventId) };
  }

  const a = (await q<Attendee>(`SELECT * FROM attendees a WHERE ${where}`, [key])).rows[0];
  // Mismo escaneo repetido porque se cortó la conexión: sigue siendo válido.
  if (a && a.event_id === eventId && a.used_at && a.used_scan === scanId) {
    return { result: 'valid', person: view(a), inside: await inside(eventId) };
  }
  const party = a && (await getParty(a.event_id));
  const result = !a ? 'unknown' : a.event_id !== eventId ? 'other' : a.cancelled ? 'cancelled' : a.used_at ? 'used' : 'closed';
  await log(a, eventId, result, s.door);
  return {
    result,
    person: a ? view(a) : null,
    party: party ? { name: party.name, starts: party.starts, ends: party.ends } : null,
    inside: await inside(eventId),
  };
});
