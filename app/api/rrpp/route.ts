import { route, UserError } from '@/lib/api';
import type { Access } from '@/lib/auth';
import { q } from '@/lib/db';
import { getParty } from '@/lib/events';
import { myParties, type MyGuest } from '@/lib/mine';
import { maskDni } from '@/lib/perms';
import { addGuests } from '@/lib/signup';

async function mine(who: Access, eventId: unknown) {
  const id = Number(eventId);
  const party = who.id !== null && Number.isInteger(id) ? (await myParties(who.id, id))[0] : undefined;
  if (!party) throw new UserError('No estás como RRPP en esa fiesta', 404);
  return party;
}

/** Su lista: solo la gente que ha traído él, con el DNI tapado y sin correos. */
export const GET = route('promote', async (_b, who, req) => {
  const { promoterId, ...party } = await mine(who, new URL(req.url).searchParams.get('event'));
  const { rows } = await q<MyGuest>(
    `SELECT id, name, dni, status, sent_at IS NOT NULL AS sent, used_at IS NOT NULL AS inside, cancelled
     FROM attendees WHERE promoter_id = $1 ORDER BY name, id`,
    [promoterId],
  );
  return { party, guests: rows.map((g) => ({ ...g, dni: maskDni(g.dni) })) };
});

export const POST = route<{ eventId: number; guests?: unknown; consent?: boolean }>('promote', async (b, who) => {
  const m = await mine(who, b.eventId);
  if (!m.open) throw new UserError('La lista de esta fiesta está cerrada');
  const party = await getParty(m.id);
  if (!party) throw new UserError('Esa fiesta ya no existe', 404);
  const r = await addGuests(party, m.promoterId, b.guests, b.consent);
  return { added: r.added.length, already: r.guests.filter((g) => !r.added.includes(g.dni)).map((g) => g.name) };
});

/** Puede quitar a alguien suyo mientras nadie lo haya aprobado o rechazado. */
export const DELETE = route<{ eventId: number; id: number }>('promote', async (b, who) => {
  const m = await mine(who, b.eventId);
  const { rowCount } = await q(`DELETE FROM attendees WHERE id = $1 AND promoter_id = $2 AND status = 'pending'`, [Number(b.id), m.promoterId]);
  if (!rowCount) throw new UserError('Ya no se puede quitar: la organización ya ha decidido');
});
