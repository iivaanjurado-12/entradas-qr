'use client';
import { useEffect, useState } from 'react';
import Bar, { pct } from '@/components/bar';
import { api } from '@/lib/client';
import { when } from '@/lib/dates';
import type { Stats } from '@/lib/stats';
import { euros, methodName } from '@/lib/types';

const DENIED: Record<string, string> = {
  used: 'Ya usada', unknown: 'QR falso o que ya no vale', other: 'De otra fiesta', date: 'De otra fecha', cancelled: 'Anulada', pending: 'Sin aprobar', unpaid: 'Sin pagar', rejected: 'El DNI no coincidía',
};
const people = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

function Arrivals({ data }: { data: Stats['arrivals'] }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(...data.map((x) => x.n));
  const peak = data.findIndex((x) => x.n === max);
  const i = at !== null && data[at] ? at : peak;
  const middle = Math.floor((data.length - 1) / 2);
  return (
    <section className="full">
      <h2>Llegadas</h2>
      <p className="read" role="status">{i === peak ? 'Hora punta: ' : ''}<b>{data[i].at}</b>, {people(data[i].n)} en 15 minutos</p>
      <div className="cols">
        {data.map((x, k) => (
          <button key={k} type="button" aria-label={`${x.at}: ${people(x.n)}`} aria-pressed={at === k} onMouseEnter={() => setAt(k)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(k)} onClick={() => setAt(k)}>
            <i style={{ height: `${(x.n / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="ticks" aria-hidden="true"><span>{data[0].at}</span>{data.length > 4 && <span>{data[middle].at}</span>}{data.length > 1 && <span>{data.at(-1)!.at}</span>}</div>
      <details><summary>Ver en tabla</summary>
        <table><thead><tr><th>Desde</th><th>Entraron</th></tr></thead><tbody>{data.map((x, k) => <tr key={k}><td>{x.at}</td><td>{x.n}</td></tr>)}</tbody></table>
      </details>
    </section>
  );
}

/** Estadísticas de una fiesta. En directo si existe; si se borró, su resumen guardado. */
export default function PartyStats({ url, live }: { url: string; live: boolean }) {
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api<Stats>(url, undefined, 'GET').then((r) => { setS(r); setError(''); }, (e) => setError(e.message));
    void load();
    if (!live) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 20_000);
    return () => clearInterval(t);
  }, [url, live]);
  if (!s) return <p className={error ? 'error' : 'empty'}>{error || 'Cargando…'}</p>;
  const over = !live || s.past;
  const left = s.listed - s.inside;
  const top = (list: { n: number }[]) => Math.max(1, ...list.map((x) => x.n));
  const drinks = s.types.reduce((n, t) => n + t.drinks, 0);
  const money = s.money;
  return (
    <>
      <h1 className="display top">{s.name}</h1>
      <p className="hint">{when(s.starts, s.ends)}{!live && '. Fiesta borrada: este es su resumen.'}</p>
      {error && <p className="error" role="alert">No se ha podido actualizar: {error}</p>}
      <div className="stats">
        <section className="full">
          <h2>Asistencia</h2>
          <div className="figs">
            <div><b>{s.inside}</b>{over ? 'vinieron' : 'dentro'}</div>
            <div><b>{left}</b>{over ? 'no vinieron' : 'faltan'}</div>
            <div><b>{s.listed}</b>en la lista</div>
            <div><b>{pct(s.inside, s.listed)} %</b>de asistencia</div>
          </div>
          {s.inside > 0 && <p className="hint">{s.fresh === s.inside ? 'Para todos era su primera vez.' : `${people(s.fresh)} por primera vez y ${s.inside - s.fresh} que ya habían venido a otra de tus fiestas.`}</p>}
          {s.review > 0 && <p className="hint">Además, {people(s.review)} sin aprobar.</p>}
        </section>
        {s.arrivals.length > 0 && <Arrivals data={s.arrivals} />}
        {s.types.length > 0 && <section>
          <h2>Tipos de entrada</h2>
          <ul className="bars">{s.types.map((t, i) => <li key={i}><Bar name={<><i className="dot" style={{ background: t.color }} />{t.name}</>} value={`${t.inside} de ${t.listed}`} part={t.listed ? t.inside / t.listed : 0} note={t.drinks ? `${t.drinks} ${t.drinks === 1 ? 'consumición' : 'consumiciones'}` : undefined} /></li>)}</ul>
          {drinks > 0 && <p className="hint">Consumiciones incluidas en las entradas de quienes han venido: {drinks}. La app no cuenta las que se han servido.</p>}
        </section>}
        {(money.count > 0 || money.pendingCount > 0) && <section>
          <h2>Dinero</h2>
          <div className="figs">
            <div><b>{euros(money.total)}</b>cobrados</div>
            <div><b>{euros(money.pending)}</b>pendientes, {people(money.pendingCount)}</div>
          </div>
          {money.count > 0 && <>
            <table><thead><tr><th>Forma de pago</th><th>Pagos</th><th>Total</th></tr></thead><tbody>{money.methods.map((m) => <tr key={m.name}><td>{methodName(m.name)}</td><td>{m.n}</td><td>{euros(m.cents)}</td></tr>)}</tbody></table>
            <table><thead><tr><th>Quién cobró</th><th>Pagos</th><th>Total</th></tr></thead><tbody>{money.by.map((m) => <tr key={m.name}><td>{m.name}</td><td>{m.n}</td><td>{euros(m.cents)}</td></tr>)}</tbody></table>
          </>}
        </section>}
        {s.promoters.length > 0 && <section>
          <h2>RRPP</h2>
          <ul className="bars">{s.promoters.map((p, i) => <li key={i}><Bar name={p.name} value={`${p.came} ${p.came === 1 ? 'vino' : 'vinieron'}`} part={p.came / Math.max(1, ...s.promoters.map((x) => x.signed))} note={`${p.signed} ${p.signed === 1 ? 'apuntada' : 'apuntadas'}, ${p.approved} ${p.approved === 1 ? 'aprobada' : 'aprobadas'}`} /></li>)}</ul>
        </section>}
        {(s.doors.length > 0 || s.denied.length > 0) && <section>
          <h2>Puerta</h2>
          <ul className="bars">{s.doors.map((d) => <li key={d.name}><Bar name={d.name} value={`${d.n} ${d.n === 1 ? 'entrada' : 'entradas'}`} part={d.n / top(s.doors)} /></li>)}</ul>
          {s.denied.length > 0 && <table><thead><tr><th>Rechazos</th><th>Veces</th></tr></thead><tbody>{s.denied.map((d) => <tr key={d.result}><td>{DENIED[d.result] ?? d.result}</td><td>{d.n}</td></tr>)}</tbody></table>}
        </section>}
      </div>
    </>
  );
}
