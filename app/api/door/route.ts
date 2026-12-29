import { route } from '@/lib/api';
import { sees } from '@/lib/auth';
import { listParties } from '@/lib/events';
import { can } from '@/lib/perms';

/** Lo que ve la puerta: sus fiestas abiertas ahora y, si no hay, cuál es la siguiente. */
export const POST = route('scan', async (_b, who) => {
  const mine = (await listParties()).filter((p) => sees(who, p.id));
  const next = mine.find((p) => p.starts && !p.open && !p.past);
  const counts = can(who, 'counts');
  return {
    open: mine.filter((p) => p.open).map(({ id, name, color, has_poster, poster_v, starts, ends, inside, total }) => ({
      id, name, color, has_poster, poster_v, starts, ends, inside: counts ? inside : null, total: counts ? total : null,
    })),
    next: next ? { name: next.name, starts: next.starts } : null,
  };
});
