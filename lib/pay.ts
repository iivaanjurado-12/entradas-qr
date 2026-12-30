import type { PoolClient } from 'pg';
import type { Access } from './auth';
import type { Method } from './types';

/** Entrada de pago, con precio y sin cobrar. a: attendees, t: ticket_types. */
export const DUE = `(a.paid_at IS NULL AND t.kind = 'paid' AND t.price > 0)`;

/** Apunta el cobro de quien lo tiene pendiente. Si dos cobran a la vez, solo cuenta el primero. */
export async function charge(c: PoolClient, eventId: number, ids: number[], method: Method, who: Access, scanId: string | null = null) {
  const { rowCount } = await c.query(
    `WITH due AS (
       SELECT a.id, a.event_id, t.price FROM attendees a JOIN ticket_types t ON t.id = a.type_id
       WHERE a.event_id = $1 AND a.id = ANY ($2::int[]) AND a.status = 'approved' AND NOT a.cancelled AND ${DUE} FOR UPDATE OF a
     ), paid AS (
       INSERT INTO payments (event_id, attendee_id, cents, method, by_name, access_id, scan_id)
       SELECT event_id, id, price, $3, $4, $5::int, $6 FROM due
     )
     UPDATE attendees a SET paid_at = now() FROM due WHERE a.id = due.id`,
    [eventId, ids, method, who.name, who.id, scanId],
  );
  return rowCount ?? 0;
}

/** Anula los cobros de estas personas: vuelven a estar pendientes. El cobro anulado queda guardado, pero no suma. */
export async function unpay(c: PoolClient, eventId: number, ids: number[], who: Access) {
  await c.query('UPDATE payments SET voided_at = now(), voided_by = $3 WHERE event_id = $1 AND attendee_id = ANY ($2::int[]) AND voided_at IS NULL', [eventId, ids, who.name]);
  const { rowCount } = await c.query('UPDATE attendees SET paid_at = NULL WHERE event_id = $1 AND id = ANY ($2::int[]) AND paid_at IS NOT NULL', [eventId, ids]);
  return rowCount ?? 0;
}

/** El DNI no coincide: la entrada vuelve a estar sin usar y se anula lo cobrado en ese mismo escaneo. */
export async function giveBack(c: PoolClient, id: number, scanId: string, who: Access) {
  const { rows } = await c.query<{ event_id: number }>(
    'UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL WHERE id = $1 AND used_scan = $2 RETURNING event_id', [id, scanId]);
  await c.query('DELETE FROM alerts WHERE scan_id = $1', [scanId]);
  const back = await c.query('UPDATE payments SET voided_at = now(), voided_by = $3 WHERE attendee_id = $1 AND scan_id = $2 AND voided_at IS NULL', [id, scanId, who.name]);
  if (back.rowCount) {
    await c.query('UPDATE attendees a SET paid_at = NULL WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.attendee_id = a.id AND p.voided_at IS NULL)', [id]);
  }
  return rows[0]?.event_id ?? null;
}
