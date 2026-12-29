import { redirect } from 'next/navigation';
import { getAccess, sees, toMe } from '@/lib/auth';
import { can } from '@/lib/perms';
import PartyPanel from './party';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const who = await getAccess();
  if (!who) redirect('/login?a=panel');
  const id = Number((await params).id);
  if (!can(who, 'view') || !Number.isInteger(id) || !sees(who, id)) redirect('/panel');
  return <PartyPanel id={id} me={toMe(who)} />;
}
