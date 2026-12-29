'use client';
import { useState } from 'react';
import Cover from '@/components/cover';
import PartyForm from '@/components/party-form';
import Sheet from '@/components/sheet';
import { api } from '@/lib/client';
import { ink, longDate, time } from '@/lib/dates';
import type { Party } from '@/lib/events';

function Card({ p }: { p: Party }) {
  return (
    <a className="card" href={`/panel/${p.id}`} style={{ '--c': p.color, '--ink': ink(p.color) } as React.CSSProperties}>
      <Cover party={p} />
      <div className="card-in">
        {p.open && <span className="tag">Puerta abierta</span>}
        <h3>{p.name}</h3>
        <p>{p.starts ? <>{longDate(p.starts)}<br />{time(p.starts)}{p.place && `, ${p.place}`}</> : 'Falta poner la fecha'}</p>
        <p className="nums">{p.open || p.past ? <><b>{p.inside}</b> de {p.total} dentro</> : <><b>{p.total}</b> {p.total === 1 ? 'persona' : 'personas'}{p.pending > 0 && `, ${p.pending} sin enviar`}</>}</p>
      </div>
    </a>
  );
}

export default function Parties({ parties }: { parties: Party[] }) {
  const [creating, setCreating] = useState(false);
  const next = parties.filter((p) => !p.past);
  const past = parties.filter((p) => p.past).reverse();
  return (
    <main className="wide">
      <header className="bar">
        <h1 className="display">Tus fiestas</h1>
        <nav>
          <a href="/puerta">Escáner</a>
          <button className="link" onClick={() => api('/api/logout').finally(() => { location.href = '/login?a=panel'; })}>Salir</button>
        </nav>
      </header>
      <button className="main new" onClick={() => setCreating(true)}>Crear fiesta</button>
      {parties.length === 0 && <p className="empty">Crea tu primera fiesta: ponle cartel, fecha y lista, y envía las entradas.</p>}
      {next.length > 0 && <section className="grid">{next.map((p) => <Card key={p.id} p={p} />)}</section>}
      {past.length > 0 && <><h2>Pasadas</h2><section className="grid old">{past.map((p) => <Card key={p.id} p={p} />)}</section></>}
      {creating && (
        <Sheet title="Nueva fiesta" onClose={() => setCreating(false)}>
          <PartyForm onSaved={(id) => { location.href = `/panel/${id}`; }} />
        </Sheet>
      )}
    </main>
  );
}
