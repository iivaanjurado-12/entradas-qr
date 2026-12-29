'use client';
import { ArrowLeft, CalendarDays, Check, Copy, MapPin, Share2, UserMinus, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import JoinForm from '@/components/join-form';
import Sheet from '@/components/sheet';
import Status from '@/components/status';
import { api } from '@/lib/client';
import { ink, when } from '@/lib/dates';
import type { MyGuest, MyParty } from '@/lib/mine';
import { MyCover } from '../parties';

type Filter = 'all' | 'pending' | 'approved' | 'inside' | 'rejected';
const FILTERS: [Filter, string, (g: MyGuest) => boolean][] = [
  ['all', 'Todos', () => true],
  ['pending', 'Por aprobar', (g) => g.status === 'pending'],
  ['approved', 'Aprobados', (g) => g.status === 'approved' && !g.cancelled],
  ['inside', 'Dentro', (g) => g.inside],
  ['rejected', 'Rechazados', (g) => g.status === 'rejected' || g.cancelled],
];
const status = (g: MyGuest): [string, string] =>
  g.status === 'pending' ? ['Por aprobar', 'wait'] : g.status === 'rejected' ? ['Rechazada', 'no'] : g.cancelled ? ['Anulada', 'off'] : g.inside ? ['Dentro', 'in'] : g.sent ? ['QR enviado', 'sent'] : ['Aprobada', 'in'];

export default function MyList({ id, owner }: { id: number; owner: string }) {
  const [party, setParty] = useState<MyParty | null>(null);
  const [guests, setGuests] = useState<MyGuest[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ party: MyParty; guests: MyGuest[] }>(`/api/rrpp?event=${id}`, undefined, 'GET');
    setParty(r.party);
    setGuests(r.guests);
  }, [id]);
  useEffect(() => {
    load().catch((e) => setMsg({ text: e.message, bad: true }));
    const t = setInterval(() => { if (document.visibilityState === 'visible') load().catch(() => {}); }, 20_000);
    return () => clearInterval(t);
  }, [load]);

  if (!party) return <main className="wide"><p className="empty">{msg?.text ?? 'Cargando…'}</p></main>;
  const url = () => `${location.origin}/apuntarse/${party.token}`;
  const s = search.trim().toLowerCase();
  const shown = guests.filter(FILTERS.find((f) => f[0] === filter)![2]).filter((g) => !s || g.name.toLowerCase().includes(s));
  const share = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <main className="wide party" style={{ '--c': party.color, '--ink': ink(party.color) } as React.CSSProperties}>
      <header className="bar"><a href="/rrpp"><ArrowLeft />Tu gente</a></header>
      <section className="hero">
        <MyCover p={party} />
        <div>
          <h1 className="display">{party.name}</h1>
          <p className="ico"><CalendarDays />{when(party.starts, party.ends)}</p>
          {party.place && <p className="ico"><MapPin />{party.place}</p>}
          <p className="count"><b>{party.signed}</b> {party.quota ? `de ${party.quota} ` : ''}en tu lista</p>
        </div>
      </section>
      {msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}
      {party.open ? (
        <div className="acts">
          <button className="main" onClick={() => { setMsg(null); setAdding(true); }}><UserPlus />Añadir personas</button>
          {share && <button onClick={() => navigator.share({ title: party.name, text: `Apúntate a ${party.name}`, url: url() }).catch(() => {})}><Share2 />Compartir enlace</button>}
          <button onClick={() => navigator.clipboard.writeText(url()).then(() => setCopied(true), () => setMsg({ text: `Tu enlace es ${url()}` }))}>{copied ? <Check /> : <Copy />}{copied ? 'Copiado' : 'Copiar enlace'}</button>
        </div>
      ) : <p className="notice">{party.past ? 'Esta fiesta ya ha pasado.' : 'La lista está cerrada. Puedes ver a tu gente, pero no añadir a nadie.'}</p>}

      {guests.length > 0 && (
        <div className="tools">
          <input type="search" aria-label="Buscar" placeholder="Buscar por nombre" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="chips">
            {FILTERS.map(([k, label, fn]) => {
              const n = guests.filter(fn).length;
              return (k !== 'rejected' || n > 0 || filter === k) && <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {n}</button>;
            })}
          </div>
        </div>
      )}
      <ul className="people mine-list">
        {shown.map((g) => {
          const [label, cls] = status(g);
          return (
            <li key={g.id}>
              <span className="data"><b>{g.name}</b><span>{g.dni}</span></span>
              <Status cls={cls} label={label} />
              {g.status === 'pending' && (
                <button className="link bad" aria-label={`Quitar a ${g.name}`} title="Quitar" onClick={() => {
                  if (confirm(`¿Quitar a ${g.name} de tu lista?`)) api('/api/rrpp', { eventId: id, id: g.id }, 'DELETE').then(() => setMsg({ text: `${g.name} ya no está en tu lista.` }), (e) => setMsg({ text: e.message, bad: true })).then(load);
                }}><UserMinus /></button>
              )}
            </li>
          );
        })}
      </ul>
      {!guests.length && <p className="empty">Todavía no has traído a nadie.{party.open && ' Añade personas o comparte tu enlace para que se apunten solas.'}</p>}
      {guests.length > 0 && !shown.length && <p className="empty">Nadie coincide con ese filtro.</p>}

      {adding && (
        <Sheet title="Añadir a tu lista" onClose={() => setAdding(false)}>
          <div className="join">
            <JoinForm owner={owner} onSend={async (body) => {
              const r = await api<{ added: number; already: string[] }>('/api/rrpp', { eventId: id, ...body });
              await load().catch(() => {});
              setAdding(false);
              setFilter('all');
              setMsg({ text: `${r.added === 1 ? '1 persona añadida' : `${r.added} personas añadidas`}, por aprobar.${r.already.length ? ` Ya estaban en la fiesta: ${r.already.join(', ')}.` : ''}` });
            }} />
          </div>
        </Sheet>
      )}
    </main>
  );
}
