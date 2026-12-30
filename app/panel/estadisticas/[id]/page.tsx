import { ArrowLeft } from 'lucide-react';
import { redirect } from 'next/navigation';
import PartyStats from '@/components/party-stats';
import { getAccess } from '@/lib/auth';

/** Resumen guardado de una fiesta borrada. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getAccess())?.owner) redirect('/login?a=panel');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) redirect('/panel/estadisticas');
  return <main className="wide"><header className="bar"><a href="/panel/estadisticas"><ArrowLeft />Todas las fiestas</a></header><PartyStats url={`/api/stats?summary=${id}`} live={false} /></main>;
}
