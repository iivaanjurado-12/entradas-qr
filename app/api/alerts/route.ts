import { route } from '@/lib/api';
import { q } from '@/lib/db';

/** Aviso visto: se borra. */
export const DELETE = route<{ id: number }>('owner', async (b) => {
  await q('DELETE FROM alerts WHERE id = $1', [Number(b.id)]);
});
