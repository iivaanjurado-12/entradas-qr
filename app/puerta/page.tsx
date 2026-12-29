import { redirect } from 'next/navigation';
import { getAccess, homeOf, toMe } from '@/lib/auth';
import { can } from '@/lib/perms';
import Scanner from './scanner';

export default async function Page() {
  const who = await getAccess();
  if (!who) redirect('/login');
  if (!can(who, 'scan')) redirect(homeOf(who));
  return <Scanner me={toMe(who)} />;
}
