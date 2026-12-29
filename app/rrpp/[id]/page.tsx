import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/auth';
import { myParties } from '@/lib/mine';
import { can } from '@/lib/perms';
import { ownerName } from '@/lib/signup';
import MyList from './list';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const who = await getAccess();
  const id = Number((await params).id);
  if (!who) redirect('/login');
  if (who.id === null || !can(who, 'promote') || !Number.isInteger(id) || !(await myParties(who.id, id)).length) redirect('/rrpp');
  return <MyList id={id} owner={ownerName()} />;
}
