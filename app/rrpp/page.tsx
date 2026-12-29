import { redirect } from 'next/navigation';
import { getAccess, homeOf, toMe } from '@/lib/auth';
import { myParties } from '@/lib/mine';
import { can } from '@/lib/perms';
import MyParties from './parties';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const who = await getAccess();
  if (!who) redirect('/login');
  if (who.id === null || !can(who, 'promote')) redirect(homeOf(who));
  return <MyParties me={toMe(who)} parties={await myParties(who.id)} />;
}
