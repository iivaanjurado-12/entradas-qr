import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import PartyPanel from './party';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession('admin'))) redirect('/login?a=panel');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) redirect('/panel');
  return <PartyPanel id={id} />;
}
