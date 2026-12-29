import { ink } from '@/lib/dates';

type Props = { party: { id: number; name: string; color: string; has_poster: boolean; poster_v: number }; className?: string };

/** El cartel de la fiesta. Si no hay, uno tipográfico con su color. */
export default function Cover({ party: p, className = '' }: Props) {
  return (
    <div className={`cover ${className}`} style={{ background: p.color, color: ink(p.color) }}>
      {p.has_poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/poster?id=${p.id}&v=${p.poster_v}`} alt={`Cartel de ${p.name}`} />
      ) : (
        <span aria-hidden="true">{p.name}</span>
      )}
    </div>
  );
}
