import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { listParties } from '@/lib/events';
import Parties from './parties';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!(await getSession('admin'))) redirect('/login?a=panel');
  return <Parties parties={await listParties()} />;
}
