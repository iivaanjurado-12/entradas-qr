import { route } from '@/lib/api';
import { listParties } from '@/lib/events';

/** Lo que ve la puerta: las fiestas abiertas ahora y, si no hay, cuál es la siguiente. */
export const POST = route('door', async () => {
  const all = await listParties();
  const next = all.find((p) => p.starts && !p.open && !p.past);
  return { open: all.filter((p) => p.open), next: next ? { name: next.name, starts: next.starts } : null };
});
