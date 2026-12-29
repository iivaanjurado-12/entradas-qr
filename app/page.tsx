import { redirect } from 'next/navigation';
import { getAccess, homeOf } from '@/lib/auth';

export default async function Home() {
  const who = await getAccess();
  redirect(who ? homeOf(who) : '/login');
}
