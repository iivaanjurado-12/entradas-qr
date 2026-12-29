import { route, UserError } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';

type Body = { token?: string; id?: number; scanId: string; reject?: boolean };

const view = (a: Attendee) => ({ id: a.id, name: a.name, dni: a.dni, usedAt: a.used_at, usedDoor: a.used_door });
const log = (id: number | null, result: string, door: string) =>
  q('INSERT INTO scans (attendee_id, result, door) VALUES ($1, $2, $3)', [id, result, door]);

export const POST = route<Body>('door', async (b, s) => {
  const scanId = String(b.scanId ?? '');
  if (scanId.length < 16 || scanId.length > 64) throw new UserError('Petición incorrecta');

  // El DNI no coincide: se devuelve la entrada a su dueño. Solo puede quien acaba de escanearla.
  if (b.reject) {
    const r = await q<Attendee>(
      'UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL WHERE id = $1 AND used_scan = $2 RETURNING *',
      [Number(b.id), scanId],
    );
    if (r.rows[0]) await log(r.rows[0].id, 'rejected', s.door);
    return { ok: true };
  }

  const byToken = typeof b.token === 'string';
  const key = byToken ? b.token!.trim().toUpperCase().slice(0, 200) : Number(b.id);
  const where = byToken ? 'token = $1' : 'id = $1';

  // Comprobar y marcar es UNA sola operación. Si dos móviles escanean el mismo QR
  // a la vez, Postgres bloquea la fila y solo uno de los dos recibe el "válido".
  const hit = await q<Attendee>(
    `UPDATE attendees SET used_at = now(), used_door = $2, used_scan = $3
     WHERE ${where} AND used_at IS NULL AND NOT cancelled RETURNING *`,
    [key, s.door, scanId],
  );
  if (hit.rows[0]) {
    await log(hit.rows[0].id, 'valid', s.door);
    return { result: 'valid', person: view(hit.rows[0]) };
  }

  const a = (await q<Attendee>(`SELECT * FROM attendees WHERE ${where}`, [key])).rows[0];
  // Mismo escaneo repetido porque se cortó la conexión: sigue siendo válido.
  if (a && a.used_at && a.used_scan === scanId) return { result: 'valid', person: view(a) };
  const result = !a ? 'unknown' : a.cancelled ? 'cancelled' : 'used';
  await log(a?.id ?? null, result, s.door);
  return { result, person: a ? view(a) : null };
});
