import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import Panel from './panel';

export default async function Page() {
  if (!(await getSession('admin'))) redirect('/login?a=panel');
  return <Panel />;
}
