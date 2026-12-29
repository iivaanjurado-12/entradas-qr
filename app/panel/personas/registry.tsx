'use client';
import { useCallback, useEffect, useState } from 'react';
import Sheet from '@/components/sheet';
import { api, hour } from '@/lib/client';
import { longDate } from '@/lib/dates';
import type { Known, Visit } from '@/lib/registry';

const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function Registry() {
  const [people, setPeople] = useState<Known[] | null>(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Known | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const load = useCallback(
    () => api<{ people: Known[] }>('/api/people', undefined, 'GET').then((r) => setPeople(r.people), (e) => setMsg({ text: e.message, bad: true })),
    [],
  );
  useEffect(() => { void load(); }, [load]);

  const s = search.trim().toLowerCase();
  const shown = (people ?? []).filter((p) => !s || `${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s));
  return (
    <main className="wide">
      <header className="bar">
        <a href="/panel">Tus fiestas</a>
        <nav>{!!people?.length && <a href="/api/export?people=1" download>Descargar CSV</a>}</nav>
      </header>
      <h1 className="display top">Personas</h1>
      <p className="hint">{people ? `${times(people.length, 'persona', 'personas')} en tu registro. ` : ''}Se guardan aunque borres la fiesta.</p>
      {msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}
      {!people && !msg && <p className="empty">Cargando…</p>}
      {!!people?.length && <input type="search" className="find" aria-label="Buscar" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />}
      <ul className="people">
        {shown.map((p) => (
          <li key={p.id}>
            <button onClick={() => { setMsg(null); setOpen(p); }}>
              <span className="data"><b>{p.name}</b><span>{p.dni}</span></span>
              <span className="st">{times(p.parties, 'fiesta', 'fiestas')}{p.entered > 0 && `, entró en ${p.entered}`}</span>
            </button>
          </li>
        ))}
      </ul>
      {people?.length === 0 && <p className="empty">Todavía no hay nadie. El registro se llena solo al añadir gente a tus fiestas.</p>}
      {!!people?.length && !shown.length && <p className="empty">Nadie coincide con esa búsqueda.</p>}
      {open && <PersonFile p={open} onClose={() => setOpen(null)} onDeleted={() => { setOpen(null); setMsg({ text: `${open.name} ya no está en tu registro.` }); void load(); }} />}
    </main>
  );
}

function PersonFile({ p, onClose, onDeleted }: { p: Known; onClose: () => void; onDeleted: () => void }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ visits: Visit[] }>(`/api/people?id=${p.id}`, undefined, 'GET').then((r) => setVisits(r.visits), (e) => setError(e.message));
  }, [p.id]);
  return (
    <Sheet title={p.name} onClose={onClose}>
      <p>DNI {p.dni}<br /><a href={`mailto:${p.email}`}>{p.email}</a></p>
      {error && <p className="error" role="alert">{error}</p>}
      {visits && (
        <ul className="visits">
          {visits.map((v, i) => (
            <li key={i}>
              <span><b>{v.party}</b>{v.starts ? longDate(v.starts) : 'Sin fecha'}{v.deleted && ' (fiesta borrada)'}</span>
              <span className={`st ${v.entered_at ? 'in' : ''}`} title={v.entered_at ? hour(v.entered_at) : undefined}>{v.entered_at ? 'Entró' : 'No entró'}</span>
            </li>
          ))}
          {!visits.length && <li>No está en ninguna fiesta.</li>}
        </ul>
      )}
      <div className="part danger">
        <button className="link bad" onClick={() => {
          if (confirm(`¿Borrar a ${p.name} del todo? Desaparecerá de tu registro y de todas las fiestas, y sus QR dejarán de valer. No se puede deshacer.`)) api('/api/people', { id: p.id }, 'DELETE').then(onDeleted, (e) => setError(e.message));
        }}>Borrar del registro y de todas las fiestas</button>
      </div>
    </Sheet>
  );
}
