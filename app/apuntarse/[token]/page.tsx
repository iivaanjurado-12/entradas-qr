import type { Metadata } from 'next';
import { ink, when } from '@/lib/dates';
import { openLink, ownerName } from '@/lib/signup';
import JoinForm from '@/components/join-form';

type Props = { params: Promise<{ token: string }> };
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const link = await openLink(token);
  if (!link) return { title: 'Enlace no disponible' };
  const { party } = link;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const info = { title: `Apúntate a ${party.name}`, description: [when(party.starts, party.ends), party.place].filter(Boolean).join('. ') };
  return { ...info, metadataBase: host ? new URL(`https://${host}`) : undefined, openGraph: { ...info, images: party.has_poster ? [`/api/signup?t=${token}&v=${party.poster_v}`] : [] } };
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  const link = await openLink(token);
  if (!link) {
    return (
      <main className="join closed">
        <h1 className="display">Este enlace ya no está activo</h1>
        <p>Pide uno nuevo a quien te lo pasó.</p>
      </main>
    );
  }
  const { party } = link;
  return (
    <main className="join" style={{ '--c': party.color, '--ink': ink(party.color) } as React.CSSProperties}>
      <section className="top-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {party.has_poster && <img src={`/api/signup?t=${token}&v=${party.poster_v}`} alt={`Cartel de ${party.name}`} />}
        <div>
          <h1 className="display">{party.name}</h1>
          <p>{when(party.starts, party.ends)}{party.place && <><br />{party.place}</>}</p>
        </div>
      </section>
      <JoinForm token={token} owner={ownerName()} />
    </main>
  );
}
