import { redirect } from 'next/navigation';
import { getAccess } from '@/lib/auth';
import Accesses from './accesses';

export default async function Page() {
  if (!(await getAccess())?.owner) redirect('/login?a=panel');
  return <Accesses />;
}
