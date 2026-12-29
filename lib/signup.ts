import { q } from './db';
import { getParty } from './events';

/** El RRPP y la fiesta de un enlace, solo si ahora mismo se puede usar para apuntarse. */
export async function openLink(token: string) {
  if (!/^[A-Z2-7]{12}$/.test(token)) return null;
  const p = (await q<{ id: number; event_id: number; type_id: number | null; quota: number | null }>(
    'SELECT id, event_id, type_id, quota FROM promoters WHERE token = $1 AND active', [token],
  )).rows[0];
  const party = p && (await getParty(p.event_id));
  return party && party.signup && !party.past && party.starts ? { promoter: p, party } : null;
}
export const ownerName = () => (process.env.MAIL_FROM ?? '').replace(/<.*>/, '').replace(/"/g, '').trim();
