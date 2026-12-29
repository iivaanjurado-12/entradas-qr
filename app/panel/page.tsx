import { redirect } from 'next/navigation';
import { getAccess, sees, toMe } from '@/lib/auth';
import { listParties } from '@/lib/events';
import { can } from '@/lib/perms';
import Parties from './parties';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const who = await getAccess();
  if (!who) redirect('/login?a=panel');
  if (!can(who, 'view')) redirect('/puerta');
  return <Parties me={toMe(who)} parties={(await listParties()).filter((p) => sees(who, p.id))} />;
}
