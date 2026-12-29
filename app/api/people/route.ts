import { route, toIds, UserError } from '@/lib/api';
import { q } from '@/lib/db';
import { listParties } from '@/lib/events';
import { cleanDni, isEmail, newToken } from '@/lib/people';
import { listPeople, updatePerson, visitsOf } from '@/lib/registry';

export const GET = route('owner', async (_b, _s, req) => {
  const id = new URL(req.url).searchParams.get('id');
  return id ? { visits: await visitsOf(Number(id) || 0) } : { people: await listPeople(), parties: await listParties() };
});

export const PATCH = route<{ id: number; name: string; dni: string; email: string }>('owner', async (b) => {
  const name = String(b.name ?? '').trim().replace(/\s+/g, ' ');
  const dni = cleanDni(String(b.dni ?? ''));
  const email = String(b.email ?? '').trim().toLowerCase();
  if (!name || dni.length < 5 || !isEmail(email)) throw new UserError('Revisa nombre, DNI y correo');
  try {
    await updatePerson(Number(b.id), name, dni, email, newToken);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new UserError('Ya hay otra persona con ese DNI');
    throw e;
  }
});

/** Borra a las personas de todas partes: registro, historial y fiestas. Sus QR dejan de valer. */
export const DELETE = route<{ ids: number[] }>('owner', async (b) => {
  const { rowCount } = await q('DELETE FROM people WHERE id = ANY ($1::int[])', [toIds(b.ids)]);
  return { done: rowCount ?? 0 };
});
