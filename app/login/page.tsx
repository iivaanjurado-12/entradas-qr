import { redirect } from 'next/navigation';
import { getAccess, homeOf } from '@/lib/auth';
import LoginForm from './form';

export default async function Page({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  const who = await getAccess().catch(() => null);
  if (who) redirect(homeOf(who));
  return <LoginForm initial={(await searchParams).a === 'panel' ? 'owner' : 'key'} />;
}
