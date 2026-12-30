import { ArrowLeft } from 'lucide-react';
import { redirect } from 'next/navigation';
import PartyStats from '@/components/party-stats';
import { getAccess } from '@/lib/auth';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getAccess())?.owner) redirect('/login?a=panel');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) redirect('/panel');
  return <main className="wide"><header className="bar"><a href={`/panel/${id}`}><ArrowLeft />La fiesta</a><nav><a href="/panel/estadisticas">Todas las fiestas</a></nav></header><PartyStats url={`/api/stats?event=${id}`} live /></main>;
}
