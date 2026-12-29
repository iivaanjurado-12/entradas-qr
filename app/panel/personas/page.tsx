import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import Registry from './registry';

export default async function Page() {
  if (!(await getSession('admin'))) redirect('/login?a=panel');
  return <Registry />;
}
