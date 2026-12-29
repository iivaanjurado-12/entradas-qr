'use client';
import { CalendarDays, Clock, LayoutGrid, LogOut, MapPin, ScanQrCode, Users } from 'lucide-react';
import { api } from '@/lib/client';
import { ink, longDate, time } from '@/lib/dates';
import type { MyParty } from '@/lib/mine';
import { can, type Me } from '@/lib/perms';

export function MyCover({ p }: { p: MyParty }) {
  return (
    <div className="cover" style={{ background: p.color, color: ink(p.color) }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.has_poster && p.open ? <img src={`/api/signup?t=${p.token}&v=${p.poster_v}`} alt={`Cartel de ${p.name}`} /> : <span aria-hidden="true">{p.name}</span>}
    </div>
  );
}

export default function MyParties({ me, parties }: { me: Me; parties: MyParty[] }) {
  const next = parties.filter((p) => !p.past);
  const past = parties.filter((p) => p.past).reverse();
  const card = (p: MyParty) => (
    <article className="card" key={p.id} style={{ '--c': p.color, '--ink': ink(p.color) } as React.CSSProperties}>
      <MyCover p={p} />
      <div className="card-in">
        {p.waiting > 0 && <span className="tag review"><Clock />{p.waiting} por aprobar</span>}
        <h3><a href={`/rrpp/${p.id}`}>{p.name}</a></h3>
        <p className="ico"><CalendarDays />{p.starts ? `${longDate(p.starts)}, ${time(p.starts)}` : 'Sin fecha'}</p>
        {p.place && <p className="ico"><MapPin />{p.place}</p>}
        <p className="nums ico"><Users /><span><b>{p.signed}</b> {p.quota ? `de ${p.quota} ` : ''}en tu lista, {p.inside} dentro</span></p>
      </div>
    </article>
  );
  return (
    <main className="wide">
      <header className="bar">
        <strong>{me.name}</strong>
        <nav>
          {can(me, 'view') && <a href="/panel"><LayoutGrid />Panel</a>}
          {can(me, 'scan') && <a href="/puerta"><ScanQrCode />Escáner</a>}
          <button className="link" aria-label="Salir" title="Salir" onClick={() => api('/api/logout').finally(() => { location.href = '/login'; })}><LogOut /></button>
        </nav>
      </header>
      <h1 className="display top">Tu gente</h1>
      <p className="hint">Elige una fiesta para añadir personas y ver tu lista.</p>
      <section className="grid mine">{next.map(card)}</section>
      {!next.length && <p className="empty">Ahora no estás en ninguna fiesta. Cuando la organización te añada a una, saldrá aquí.</p>}
      {past.length > 0 && <><h2>Pasadas</h2><section className="grid old">{past.map(card)}</section></>}
    </main>
  );
}
