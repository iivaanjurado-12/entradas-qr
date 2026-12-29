import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/auth';
import Registry from './registry';

export default async function Page() {
  if (!(await getAccess())?.owner) redirect('/login?a=panel');
  return <Registry />;
}
