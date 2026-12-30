'use client';
import { ChartColumn, TriangleAlert, CalendarDays, Clock, KeyRound, LogOut, MapPin, Megaphone, Plus, ScanQrCode, Settings, Trash2, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Cover from '@/components/cover';
import PartyForm from '@/components/party-form';
import PartySettings, { deleteParty } from '@/components/party-settings';
import Sheet from '@/components/sheet';
import { ink, longDate, time } from '@/lib/dates';
import type { Party } from '@/lib/events';
import { logout } from '@/lib/offline';
import { can, type Me } from '@/lib/perms';

function Card({ p, owner, onOptions, onDelete }: { p: Party; owner: boolean; onOptions: () => void; onDelete: () => void }) {
  return (
    <article className="card" style={{ '--c': p.color, '--ink': ink(p.color) } as React.CSSProperties}>
      <Cover party={p} />
      <div className="card-in">
        {p.open && <span className="tag">Puerta abierta</span>}
        {owner && p.alerts > 0 && <span className="tag alert"><TriangleAlert />{p.alerts} {p.alerts === 1 ? 'aviso' : 'avisos'} de la puerta</span>}
        {p.review > 0 && <span className="tag review"><Clock />{p.review} por aprobar</span>}
        <h3><a href={`/panel/${p.id}`}>{p.name}</a></h3>
        <p className="ico"><CalendarDays />{p.starts ? `${longDate(p.starts)}, ${time(p.starts)}` : 'Falta poner la fecha'}</p>
        {p.place && <p className="ico"><MapPin />{p.place}</p>}
        <p className="nums ico"><Users /><span>{p.open || p.past ? <><b>{p.inside}</b> de {p.total} dentro</> : <><b>{p.total}</b> {p.total === 1 ? 'persona' : 'personas'}{p.pending > 0 && `, ${p.pending} sin enviar`}</>}</span></p>
        {owner && <><button className="link" aria-label={`Ajustes de ${p.name}`} onClick={onOptions}><Settings />Ajustes</button>
        <button className="link bad" aria-label={`Borrar ${p.name}`} onClick={onDelete}><Trash2 />Borrar</button></>}
      </div>
    </article>
  );
}

export default function Parties({ me, parties }: { me: Me; parties: Party[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [options, setOptions] = useState<Party | null>(null);
  const [msg, setMsg] = useState('');
  const gone = (p: Party) => { setMsg(`${p.name} borrada. Su gente sigue en Personas y su resumen, en Estadísticas.`); setOptions(null); router.refresh(); };
  const card = (p: Party) => (
    <Card key={p.id} p={p} owner={me.owner} onOptions={() => { setMsg(''); setOptions(p); }} onDelete={() => deleteParty(p).then((ok) => ok && gone(p), (e) => setMsg(e.message))} />
  );
  const next = parties.filter((p) => !p.past);
  const past = parties.filter((p) => p.past).reverse();
  return (
    <main className="wide">
      <header className="bar">
        <h1 className="display">Tus fiestas</h1>
        <nav>
          {!me.owner && can(me, 'promote') && <a href="/rrpp"><Megaphone />Mi gente</a>}
          {can(me, 'scan') && <a href="/puerta"><ScanQrCode />Escáner</a>}
          <button className="link" aria-label="Salir" title="Salir" onClick={() => void logout(me.owner ? '/login?a=panel' : '/login')}><LogOut /></button>
        </nav>
      </header>
      {me.owner && <div className="new">
        <button className="main" onClick={() => setCreating(true)}><Plus />Crear fiesta</button>
        <a className="btn" href="/panel/estadisticas"><ChartColumn />Estadísticas</a>
        <a className="btn" href="/panel/personas"><Users />Personas</a>
        <a className="btn" href="/panel/accesos"><KeyRound />Accesos</a>
      </div>}
      {msg && <p className="notice" role="status">{msg}</p>}
      {parties.length === 0 && <p className="empty">{me.owner ? 'Crea tu primera fiesta: ponle cartel, fecha y lista, y envía las entradas.' : 'No tienes ninguna fiesta asignada.'}</p>}
      {next.length > 0 && <section className="grid">{next.map(card)}</section>}
      {past.length > 0 && <><h2>Pasadas</h2><section className="grid old">{past.map(card)}</section></>}
      {options && (
        <PartySettings party={options} onClose={() => setOptions(null)} onSaved={() => { setMsg(`Cambios guardados en ${options.name}.`); router.refresh(); }}
          onDeleted={() => gone(options)} />
      )}
      {creating && (
        <Sheet title="Nueva fiesta" onClose={() => setCreating(false)}>
          <PartyForm onSaved={(id) => { location.href = `/panel/${id}`; }} />
        </Sheet>
      )}
    </main>
  );
}
