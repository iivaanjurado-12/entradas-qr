import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import Scanner from './scanner';

export default async function Page() {
  const s = await getSession('door');
  if (!s) redirect('/login');
  return <Scanner door={s.door} admin={s.role === 'admin'} />;
}
