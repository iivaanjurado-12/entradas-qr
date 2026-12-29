import { UserError } from './api';
import { q, tx } from './db';
import { getParty, type Party } from './events';
import { newToken } from './people';
import { checkGuest, cleanDni, MAX_GUESTS, type Guest } from './validate';

/** Si los RRPP pueden traer gente ahora mismo. */
export const isOpen = (p: Party) => p.signup && !p.past && !!p.starts;

/** El RRPP y la fiesta de un enlace, solo si ahora mismo se puede usar para apuntarse. */
export async function openLink(token: string) {
  if (!/^[A-Z2-7]{12}$/.test(token)) return null;
  const p = (await q<{ id: number; event_id: number; type_id: number | null; quota: number | null }>(
    'SELECT id, event_id, type_id, quota FROM promoters WHERE token = $1 AND active', [token],
  )).rows[0];
  const party = p && (await getParty(p.event_id));
  return party && isOpen(party) ? { promoter: p, party } : null;
}
export const ownerName = () => (process.env.MAIL_FROM ?? '').replace(/<.*>/, '').replace(/"/g, '').trim();

/** Apunta a varias personas a nombre de un RRPP, todas por aprobar. Devuelve los DNI que no estaban ya en la fiesta. */
export async function addGuests(party: Party, promoterId: number, input: unknown, consent: unknown) {
  if (consent !== true) throw new UserError('Falta aceptar el uso de los datos');
  const list = (Array.isArray(input) ? input : []) as Partial<Guest>[];
  if (!list.length || list.length > MAX_GUESTS) throw new UserError(`Puedes apuntar de 1 a ${MAX_GUESTS} personas a la vez`);
  const guests = list.map((g) => ({
    name: String(g?.name ?? '').trim().replace(/\s+/g, ' '),
    dni: cleanDni(String(g?.dni ?? '')),
    email: String(g?.email ?? '').trim().toLowerCase(),
    passport: g?.passport === true,
  }));
  guests.forEach((g, i) => {
    const bad = Object.values(checkGuest(g))[0];
    if (bad) throw new UserError(`Persona ${i + 1}: ${bad}`);
  });
  const dnis = guests.map((g) => g.dni);
  if (new Set(dnis).size < dnis.length) throw new UserError('Has puesto el mismo DNI dos veces');

  return tx(async (c) => {
    // El bloqueo evita que dos envíos a la vez se salten el máximo del RRPP.
    const p = (await c.query('SELECT active, quota, type_id FROM promoters WHERE id = $1 FOR UPDATE', [promoterId])).rows[0];
    if (!p?.active) throw new UserError('Este enlace ya no está activo', 404);
    if (p.quota !== null) {
      const { rows } = await c.query(
        `SELECT count(*) FILTER (WHERE promoter_id = $1 AND status <> 'rejected' AND NOT cancelled)::int AS used,
           count(*) FILTER (WHERE dni = ANY ($3::text[]))::int AS already FROM attendees WHERE event_id = $2`,
        [promoterId, party.id, dnis],
      );
      const left = Math.max(0, p.quota - rows[0].used);
      if (guests.length - rows[0].already > left) throw new UserError(left ? `Solo quedan ${left} ${left === 1 ? 'plaza' : 'plazas'}` : 'Ya no quedan plazas');
    }
    const { rows } = await c.query<{ dni: string }>(
      `INSERT INTO attendees (event_id, promoter_id, status, type_id, name, dni, email, token)
       SELECT $1::int, $2::int, 'pending', $3::int, * FROM unnest($4::text[], $5::text[], $6::text[], $7::text[])
       ON CONFLICT (event_id, dni) DO NOTHING RETURNING dni`,
      [party.id, promoterId, p.type_id ?? party.types[0]?.id ?? null, guests.map((g) => g.name), dnis, guests.map((g) => g.email), guests.map(newToken)],
    );
    return { added: rows.map((r) => r.dni), guests };
  });
}
