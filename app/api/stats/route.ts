import { route, UserError } from '@/lib/api';
import { overview, partyStats, savedStats } from '@/lib/stats';

/** ?event= una fiesta, ?summary= una ya borrada, sin nada la comparación entre todas. */
export const GET = route('owner', async (_b, _w, req) => {
  const p = new URL(req.url).searchParams;
  if (!p.has('event') && !p.has('summary')) return overview();
  const id = Number(p.get('event') ?? p.get('summary'));
  const stats = Number.isInteger(id) ? await (p.has('event') ? partyStats(id) : savedStats(id)) : null;
  if (!stats) throw new UserError('Esa fiesta ya no existe', 404);
  return stats;
});
