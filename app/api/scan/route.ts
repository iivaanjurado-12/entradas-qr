import { route, UserError } from '@/lib/api';
import { sees, type Access } from '@/lib/auth';
import { q, tx, type Attendee } from '@/lib/db';
import { getParty, OPEN } from '@/lib/events';
import { charge, DUE, giveBack } from '@/lib/pay';
import { can, maskDni } from '@/lib/perms';
import { isMethod, type TypeInfo } from '@/lib/types';

/** eventId solo llega si hay varias fiestas a la vez y el portero ha elegido controlar una. */
type Body = { eventId?: number | null; token?: string; id?: number; scanId: string; reject?: boolean; pay?: string };

const view = (a: Attendee, who: Access) => ({ id: a.id, name: a.name, dni: can(who, 'dni') ? a.dni : maskDni(a.dni), usedAt: a.used_at, usedDoor: a.used_door });
const log = (a: Pick<Attendee, 'id' | 'event_id'> | undefined, result: string, who: Access) =>
  q('INSERT INTO scans (attendee_id, event_id, result, door, access_id) VALUES ($1, $2, $3, $4, $5)', [a?.id ?? null, a?.event_id ?? null, result, who.name, who.id]);
const partyOf = async (a: Attendee) => {
  const p = await getParty(a.event_id);
  return p && { name: p.name, starts: p.starts, ends: p.ends, color: p.color, past: p.past, open: p.open };
};

const typeOf = async (a: Attendee) =>
  (await q<TypeInfo>('SELECT name, color, drinks, kind, price FROM ticket_types WHERE id = $1', [a.type_id])).rows[0] ?? null;

class NoEntry extends Error {}

export const POST = route<Body>('scan', async (b, who) => {
  const scanId = String(b.scanId ?? '');
  const only = b.eventId == null ? null : Number(b.eventId);
  if (scanId.length < 16 || scanId.length > 64 || (only !== null && !Number.isInteger(only))) throw new UserError('Petición incorrecta');

  // El DNI no coincide: se devuelve la entrada a su dueño. Solo puede quien acaba de escanearla.
  if (b.reject) {
    const id = Number(b.id);
    const eventId = await tx((c) => giveBack(c, id, scanId, who));
    if (eventId) await log({ id, event_id: eventId }, 'rejected', who);
    return { ok: true };
  }

  if (b.pay !== undefined && (!isMethod(b.pay) || !can(who, 'charge'))) throw new UserError('No tienes permiso para cobrar', 403);

  const byToken = typeof b.token === 'string';
  if (!byToken && !can(who, 'search')) throw new UserError('No tienes permiso para dar paso sin QR', 403);
  const key = byToken ? b.token!.trim().toUpperCase().slice(0, 200) : Number(b.id);
  const where = byToken ? 'a.token = $1' : 'a.id = $1';

  // Comprobar y marcar es UNA sola operación. Si dos móviles escanean el mismo QR
  // a la vez, Postgres bloquea la fila y solo uno de los dos recibe el "válido".
  // Además la fiesta de esa entrada tiene que estar en fecha: si no, ni pasa ni se gasta.
  // Y si es de pago y está pendiente, tampoco: antes hay que cobrarla.
  const ENTER = `UPDATE attendees a SET used_at = now(), used_door = $2, used_scan = $3 FROM events e
     WHERE ${where} AND e.id = a.event_id AND ${OPEN} AND ($4::int IS NULL OR a.event_id = $4)
       AND ($5::int[] IS NULL OR a.event_id = ANY($5))
       AND a.used_at IS NULL AND NOT a.cancelled AND a.status = 'approved'
       AND NOT EXISTS (SELECT 1 FROM ticket_types t WHERE t.id = a.type_id AND ${DUE}) RETURNING a.*`;
  const args = [key, who.name, scanId, only, who.events];
  // Cobrar y dar paso va junto: si al final no puede entrar, tampoco queda cobrada.
  const hit = b.pay === undefined ? await q<Attendee>(ENTER, args) : await tx(async (c) => {
    const a = (await c.query<Attendee>(`SELECT * FROM attendees a WHERE ${where}`, [key])).rows[0];
    if (a) await charge(c, a.event_id, [a.id], b.pay as 'cash', who, scanId);
    const r = await c.query<Attendee>(ENTER, args);
    if (!r.rowCount) throw new NoEntry();
    return r;
  }).catch((e) => {
    if (e instanceof NoEntry) return { rows: [] as Attendee[] };
    throw e;
  });
  if (hit.rows[0]) {
    await log(hit.rows[0], 'valid', who);
    return { result: 'valid', person: view(hit.rows[0], who), party: await partyOf(hit.rows[0]), type: await typeOf(hit.rows[0]) };
  }

  const a = (await q<Attendee>(`SELECT * FROM attendees a WHERE ${where}`, [key])).rows[0];
  if (!a) {
    await log(undefined, 'unknown', who);
    return { result: 'unknown', person: null, party: null };
  }
  // Fiesta que este acceso no puede ver: no se le enseñan los datos de la persona.
  if (!sees(who, a.event_id)) {
    await log(a, 'other', who);
    return { result: 'other', person: null, party: null };
  }
  const party = await partyOf(a);
  const type = await typeOf(a);
  // Mismo escaneo repetido porque se cortó la conexión: sigue siendo válido.
  if (a.used_at && a.used_scan === scanId) return { result: 'valid', person: view(a, who), party, type };
  const result = !party?.open ? 'date' : only !== null && a.event_id !== only ? 'other' : a.status !== 'approved' ? 'pending' : a.cancelled ? 'cancelled' : a.used_at ? 'used' : 'unpaid';
  // Quien puede cobrar la va a resolver ahora mismo: no es un rechazo.
  if (result !== 'unpaid' || !can(who, 'charge')) await log(a, result, who);
  return { result, person: view(a, who), party, type };
});
