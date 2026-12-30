import { route, toIds, UserError } from '@/lib/api';
import { sees } from '@/lib/auth';
import { cleanDni, dniOk, isEmail, newToken, parsePeople } from '@/lib/people';
import { getParty } from '@/lib/events';
import { can, maskDni } from '@/lib/perms';
import { q, tx, type Attendee } from '@/lib/db';
import { charge, unpay } from '@/lib/pay';
import { isMethod, plain } from '@/lib/types';
import { movePerson, syncPeople } from '@/lib/registry';

type Payment = { cents: number; method: string; by: string; at: string };

export const GET = route('view', async (_b, who, req) => {
  const party = await getParty(Number(new URL(req.url).searchParams.get('event')));
  if (!party || !sees(who, party.id)) throw new UserError('Esa fiesta ya no existe', 404);
  // El código del QR no sale nunca al navegador.
  const { rows } = await q<Attendee & { known: { name: string; email: string } | null; payment: Payment | null }>(
    `SELECT a.id, a.name, a.dni, a.email, a.cancelled, a.sent_at, a.send_error, a.used_at, a.used_door, a.type_id, a.status, a.promoter_id, a.reviewed_by, a.reviewed_at, a.paid_at,
       (SELECT json_build_object('cents', y.cents, 'method', y.method, 'by', y.by_name, 'at', y.at) FROM payments y WHERE y.attendee_id = a.id AND y.voided_at IS NULL ORDER BY y.at LIMIT 1) AS payment,
       CASE WHEN a.status = 'pending' AND p.id IS NOT NULL THEN json_build_object('name', p.name, 'email', p.email) END AS known
     FROM attendees a LEFT JOIN people p ON p.dni = a.dni WHERE a.event_id = $1 ORDER BY a.name, a.id`,
    [party.id],
  );
  return { people: rows.map((a) => ({
    ...a,
    dniOk: dniOk(a.dni),
    dni: can(who, 'dni') ? a.dni : maskDni(a.dni),
    email: can(who, 'edit') || can(who, 'send') || can(who, 'approve') ? a.email : '',
    // Quién decidió solo lo ven quienes pueden decidir.
    reviewed_by: can(who, 'approve') ? a.reviewed_by : null,
    reviewed_at: can(who, 'approve') ? a.reviewed_at : null,
    payment: can(who, 'charge') ? a.payment : null,
    known: who.owner ? a.known : null,
  })), party, promoters: (await q('SELECT id, name FROM promoters WHERE event_id = $1 ORDER BY name', [party.id])).rows,
  // Lo que no cuadró al volver la conexión de la puerta.
  alerts: who.owner ? (await q('SELECT id, kind, name, door, at, other_door, other_at FROM alerts WHERE event_id = $1 ORDER BY at DESC', [party.id])).rows : [] };
});

export const POST = route<{ eventId: number; text?: string; personIds?: number[]; typeId?: number }>('edit', async (b, who) => {
  const party = await getParty(Number(b.eventId));
  if (!party || !sees(who, party.id)) throw new UserError('Esa fiesta ya no existe', 404);
  // Sin tipo elegido, el primero de la fiesta.
  const typeId = b.typeId ?? party.types[0]?.id ?? null;
  if (typeId !== null && !party.types.some((x) => x.id === typeId)) throw new UserError('Ese tipo de entrada ya no existe');
  if (Array.isArray(b.personIds)) {
    if (!who.owner) throw new UserError('No tienes permiso para esto', 403);
    const ids = b.personIds.map(Number).filter(Number.isInteger).slice(0, 5000);
    const { rowCount } = await q(
      `INSERT INTO attendees (event_id, person_id, name, dni, email, token, type_id)
       SELECT $1::int, p.id, p.name, p.dni, p.email, x.token, $4::int
       FROM unnest($2::int[], $3::text[]) AS x(id, token) JOIN people p ON p.id = x.id
       ON CONFLICT (event_id, dni) DO NOTHING`,
      [party.id, ids, ids.map(newToken), typeId],
    );
    return { added: rowCount ?? 0, problems: [] };
  }
  const { people, problems } = parsePeople(String(b.text ?? ''));
  if (people.length > 5000) throw new UserError('Máximo 5000 personas por importación');
  let added = 0;
  if (people.length) {
    const seen = new Set<string>();
    const fresh = people.filter((p) => {
      if (seen.has(p.dni)) { problems.push(`Línea ${p.line}: el DNI ${p.dni} está repetido en la lista. No se ha importado.`); return false; }
      seen.add(p.dni);
      return true;
    });
    const unknown = new Set<string>();
    const typeOf = (name: string) => {
      if (!name) return typeId;
      const found = party.types.find((x) => plain(x.name) === plain(name));
      if (!found) unknown.add(name);
      return found?.id ?? typeId;
    };
    const { rows } = await q<{ dni: string }>(
      `INSERT INTO attendees (event_id, name, dni, email, token, type_id)
       SELECT $5::int, * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $6::int[])
       ON CONFLICT (event_id, dni) DO NOTHING RETURNING dni`,
      [fresh.map((p) => p.name), fresh.map((p) => p.dni), fresh.map((p) => p.email), fresh.map(newToken), party.id, fresh.map((p) => typeOf(p.type))],
    );
    added = rows.length;
    const fallback = party.types.find((x) => x.id === typeId)?.name;
    for (const n of unknown) problems.push(`No existe el tipo de entrada "${n.slice(0, 40)}". A esas personas se les ha puesto ${fallback}.`);
    await syncPeople(party.id);
    const done = new Set(rows.map((r) => r.dni));
    for (const p of fresh) {
      if (!done.has(p.dni)) problems.push(`Línea ${p.line}: el DNI ${p.dni} ya estaba en esta fiesta. No se ha tocado.`);
      else if (!dniOk(p.dni)) problems.push(`Línea ${p.line}: ${p.name} importado, pero la letra de ${p.dni} no cuadra. Revísalo (si es pasaporte, es normal).`);
    }
  }
  return { added, problems };
});

export const PATCH = route<{ id: number; action: string; name?: string; dni?: string; email?: string; typeId?: number }>('edit', async (b, who) => {
  const id = Number(b.id);
  const row = (await q<{ event_id: number }>('SELECT event_id FROM attendees WHERE id = $1', [id])).rows[0];
  if (!row || !sees(who, row.event_id)) throw new UserError('Esa persona ya no está en la lista', 404);
  if (b.action === 'undo' && !who.owner) throw new UserError('Solo la organización puede deshacer una entrada', 403);
  if (b.action === 'undo') await q('UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL WHERE id = $1', [id]);
  else if (b.action === 'cancel') await q('UPDATE attendees SET cancelled = TRUE WHERE id = $1', [id]);
  else if (b.action === 'restore') await q('UPDATE attendees SET cancelled = FALSE WHERE id = $1', [id]);
  else if (b.action === 'edit') {
    const name = String(b.name ?? '').trim();
    const dni = cleanDni(String(b.dni ?? ''));
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!name || dni.length < 5 || !isEmail(email)) throw new UserError('Revisa nombre, DNI y correo');
    const typeId = b.typeId ?? null;
    if (typeId !== null && !(await q('SELECT 1 FROM ticket_types WHERE id = $1 AND event_id = $2', [typeId, row.event_id])).rowCount) throw new UserError('Ese tipo de entrada ya no existe');
    try {
      // Si cambia el correo, el QR anterior deja de valer: pudo llegarle a otra persona.
      await q(
        `UPDATE attendees SET name = $2, dni = $3, email = $4, type_id = COALESCE($6::int, type_id),
           token      = CASE WHEN email <> $4 THEN $5 ELSE token END,
           sent_at    = CASE WHEN email <> $4 THEN NULL ELSE sent_at END,
           send_error = CASE WHEN email <> $4 THEN NULL ELSE send_error END
         WHERE id = $1`,
        [id, name, dni, email, newToken(), typeId],
      );
      await movePerson(id);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new UserError('Ya hay otra persona con ese DNI en esta fiesta');
      throw e;
    }
  } else throw new UserError('Acción desconocida');
});

/** Quita a varias personas de su fiesta. Siguen en el registro. */
export const DELETE = route<{ ids: number[] }>('owner', async (b) => {
  const { rowCount } = await q('DELETE FROM attendees WHERE id = ANY ($1::int[])', [toIds(b.ids)]);
  return { done: rowCount ?? 0 };
});

/** La misma operación sobre varias personas de una fiesta: aprobar, rechazar, anular, reactivar, cambiar de tipo o cobrar. */
export const PUT = route<{ eventId: number; ids: number[]; action: string; typeId?: number; method?: string }>('view', async (b, who) => {
  const party = await getParty(Number(b.eventId));
  if (!party || !sees(who, party.id)) throw new UserError('Esa fiesta ya no existe', 404);
  const review = b.action === 'approve' || b.action === 'reject';
  if (b.action === 'unpay' ? !who.owner : !can(who, review ? 'approve' : b.action === 'pay' ? 'charge' : 'edit')) throw new UserError('No tienes permiso para esto', 403);
  const where = 'WHERE event_id = $1 AND id = ANY ($2::int[])';
  const args = [party.id, toIds(b.ids)];
  // Queda apuntado quién decide. Si dos lo hacen a la vez, cuenta el primero.
  const signed = 'reviewed_by = $3, reviewed_access = $4::int, reviewed_at = now()';
  let n: number | null;
  if (b.action === 'cancel') n = (await q(`UPDATE attendees SET cancelled = TRUE ${where} AND NOT cancelled`, args)).rowCount;
  else if (b.action === 'restore') n = (await q(`UPDATE attendees SET cancelled = FALSE ${where} AND cancelled`, args)).rowCount;
  else if (b.action === 'type') {
    if (!party.types.some((x) => x.id === b.typeId)) throw new UserError('Ese tipo de entrada ya no existe');
    n = (await q(`UPDATE attendees SET type_id = $3 ${where}`, [...args, b.typeId])).rowCount;
  } else if (b.action === 'approve') {
    n = (await q(`UPDATE attendees SET status = 'approved', ${signed} ${where} AND status <> 'approved'`, [...args, who.name, who.id])).rowCount;
    await syncPeople(party.id);
  } else if (b.action === 'reject') n = (await q(`UPDATE attendees SET status = 'rejected', ${signed} ${where} AND status = 'pending'`, [...args, who.name, who.id])).rowCount;
  else if (b.action === 'pay') {
    const method = b.method;
    if (!isMethod(method)) throw new UserError('Elige cómo ha pagado');
    n = await tx((c) => charge(c, party.id, toIds(b.ids), method, who));
  } else if (b.action === 'unpay') n = await tx((c) => unpay(c, party.id, toIds(b.ids), who));
  else throw new UserError('Acción desconocida');
  return { done: n ?? 0 };
});
