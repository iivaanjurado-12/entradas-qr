import { route, UserError } from '@/lib/api';
import { sees } from '@/lib/auth';
import { cleanDni, dniOk, isEmail, newToken, parsePeople } from '@/lib/people';
import { getParty } from '@/lib/events';
import { can, maskDni } from '@/lib/perms';
import { q, type Attendee } from '@/lib/db';
import { movePerson, syncPeople } from '@/lib/registry';

export const GET = route('view', async (_b, who, req) => {
  const party = await getParty(Number(new URL(req.url).searchParams.get('event')));
  if (!party || !sees(who, party.id)) throw new UserError('Esa fiesta ya no existe', 404);
  // El código del QR no sale nunca al navegador.
  const { rows } = await q<Attendee>(
    'SELECT id, name, dni, email, cancelled, sent_at, send_error, used_at, used_door FROM attendees WHERE event_id = $1 ORDER BY name, id',
    [party.id],
  );
  return { people: rows.map((a) => ({
    ...a,
    dniOk: dniOk(a.dni),
    dni: can(who, 'dni') ? a.dni : maskDni(a.dni),
    email: can(who, 'edit') || can(who, 'send') ? a.email : '',
  })), party };
});

export const POST = route<{ eventId: number; text?: string; personIds?: number[] }>('edit', async (b, who) => {
  const party = await getParty(Number(b.eventId));
  if (!party || !sees(who, party.id)) throw new UserError('Esa fiesta ya no existe', 404);
  if (Array.isArray(b.personIds)) {
    if (!who.owner) throw new UserError('No tienes permiso para esto', 403);
    const ids = b.personIds.map(Number).filter(Number.isInteger).slice(0, 5000);
    const { rowCount } = await q(
      `INSERT INTO attendees (event_id, person_id, name, dni, email, token)
       SELECT $1::int, p.id, p.name, p.dni, p.email, x.token
       FROM unnest($2::int[], $3::text[]) AS x(id, token) JOIN people p ON p.id = x.id
       ON CONFLICT (event_id, dni) DO NOTHING`,
      [party.id, ids, ids.map(newToken)],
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
    const { rows } = await q<{ dni: string }>(
      `INSERT INTO attendees (event_id, name, dni, email, token)
       SELECT $5::int, * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
       ON CONFLICT (event_id, dni) DO NOTHING RETURNING dni`,
      [fresh.map((p) => p.name), fresh.map((p) => p.dni), fresh.map((p) => p.email), fresh.map(newToken), party.id],
    );
    added = rows.length;
    await syncPeople(party.id);
    const done = new Set(rows.map((r) => r.dni));
    for (const p of fresh) {
      if (!done.has(p.dni)) problems.push(`Línea ${p.line}: el DNI ${p.dni} ya estaba en esta fiesta. No se ha tocado.`);
      else if (!dniOk(p.dni)) problems.push(`Línea ${p.line}: ${p.name} importado, pero la letra de ${p.dni} no cuadra. Revísalo (si es pasaporte, es normal).`);
    }
  }
  return { added, problems };
});

export const PATCH = route<{ id: number; action: string; name?: string; dni?: string; email?: string }>('edit', async (b, who) => {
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
    try {
      // Si cambia el correo, el QR anterior deja de valer: pudo llegarle a otra persona.
      await q(
        `UPDATE attendees SET name = $2, dni = $3, email = $4,
           token      = CASE WHEN email <> $4 THEN $5 ELSE token END,
           sent_at    = CASE WHEN email <> $4 THEN NULL ELSE sent_at END,
           send_error = CASE WHEN email <> $4 THEN NULL ELSE send_error END
         WHERE id = $1`,
        [id, name, dni, email, newToken()],
      );
      await movePerson(id);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new UserError('Ya hay otra persona con ese DNI en esta fiesta');
      throw e;
    }
  } else throw new UserError('Acción desconocida');
});

export const DELETE = route<{ id: number }>('owner', async (b) => {
  await q('DELETE FROM attendees WHERE id = $1', [Number(b.id)]);
});
