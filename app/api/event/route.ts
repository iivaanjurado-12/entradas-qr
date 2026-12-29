import { route, UserError } from '@/lib/api';
import { q } from '@/lib/db';

type Body = { name?: string; date?: string; place?: string; message?: string };
const t = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);

export const POST = route<Body>('admin', async (b) => {
  await q('UPDATE event SET name = $1, date = $2, place = $3, message = $4 WHERE id = 1', [t(b.name, 120), t(b.date, 120), t(b.place, 160), t(b.message, 1500)]);
});

/** reset: vuelve a dejar todas las entradas sin usar. wipe: borra a todas las personas. */
export const DELETE = route<{ mode: string; confirm: string }>('admin', async (b) => {
  if (b.confirm !== 'BORRAR') throw new UserError('Escribe BORRAR para confirmar');
  if (b.mode === 'reset') {
    await q('UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL');
    await q('DELETE FROM scans');
  } else if (b.mode === 'wipe') {
    await q('DELETE FROM scans');
    await q('DELETE FROM attendees');
  } else throw new UserError('Acción desconocida');
});
