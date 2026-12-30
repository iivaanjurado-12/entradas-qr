import { ArrowLeft } from 'lucide-react';
import { redirect } from 'next/navigation';
import Bar, { pct } from '@/components/bar';
import { getAccess } from '@/lib/auth';
import { longDate } from '@/lib/dates';
import { overview, type Row } from '@/lib/stats';
import { euros } from '@/lib/types';

export default async function Page() {
  if (!(await getAccess())?.owner) redirect('/login?a=panel');
  const { rows, loyal, people, back } = await overview();
  const done = rows.filter((r) => !r.upcoming);
  const max = Math.max(1, ...done.map((r) => r.inside));
  const total = done.reduce((n, r) => n + (r.cents ?? 0), 0);
  const note = (r: Row) => [
    r.starts ? longDate(r.starts) : 'Sin fecha', `${pct(r.inside, r.listed)} % de ${r.listed}`,
    ...(r.inside ? [`${r.fresh} por primera vez`] : []), ...(r.cents ? [`${euros(r.cents)} cobrados`] : []), ...(r.id ? [] : [r.summary ? 'borrada' : 'borrada, solo queda la asistencia']),
  ].join(', ');
  return (
    <main className="wide">
      <header className="bar"><a href="/panel"><ArrowLeft />Tus fiestas</a></header>
      <h1 className="display top">Estadísticas</h1>
      {done.length === 0 ? <p className="empty">Cuando celebres tu primera fiesta, aquí verás cómo fue.</p> : (
        <div className="stats">
          <section className="full">
            <h2>Todas tus fiestas</h2>
            <div className="figs">
              <div><b>{done.length}</b>{done.length === 1 ? 'fiesta' : 'fiestas'}</div>
              <div><b>{people}</b>personas distintas</div>
              <div><b>{back}</b>han repetido</div>
              {total > 0 && <div><b>{euros(total)}</b>cobrados</div>}
            </div>
          </section>
          <section>
            <h2>Cuánta gente vino a cada una</h2>
            <ul className="bars">
              {done.map((r, i) => {
                const bar = <Bar name={r.name} value={String(r.inside)} part={r.inside / max} note={note(r)} />;
                const href = r.id ? `/panel/${r.id}/estadisticas` : r.summary ? `/panel/estadisticas/${r.summary}` : null;
                return <li key={i}>{href ? <a href={href}>{bar}</a> : bar}</li>;
              })}
            </ul>
          </section>
          {loyal.length > 0 && <section>
            <h2>Los más fieles</h2>
            <table><thead><tr><th>Persona</th><th>Fiestas</th></tr></thead><tbody>{loyal.map((p, i) => <tr key={i}><td>{p.name}</td><td>{p.times}</td></tr>)}</tbody></table>
          </section>}
        </div>
      )}
    </main>
  );
}
