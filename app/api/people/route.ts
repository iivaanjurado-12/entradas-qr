import { route } from '@/lib/api';
import { q } from '@/lib/db';
import { listPeople, visitsOf } from '@/lib/registry';

export const GET = route('admin', async (_b, _s, req) => {
  const id = new URL(req.url).searchParams.get('id');
  return id ? { visits: await visitsOf(Number(id) || 0) } : { people: await listPeople() };
});

/** Borra a la persona de todas partes: registro, historial y fiestas. Sus QR dejan de valer. */
export const DELETE = route<{ id: number }>('admin', async (b) => {
  await q('DELETE FROM people WHERE id = $1', [Number(b.id)]);
});
