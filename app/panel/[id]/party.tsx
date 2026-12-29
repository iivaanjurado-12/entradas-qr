'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Cover from '@/components/cover';
import PartyForm from '@/components/party-form';
import Sheet from '@/components/sheet';
import { api, hour } from '@/lib/client';
import { ink, when } from '@/lib/dates';
import type { Party } from '@/lib/events';

type Person = {
  id: number; name: string; dni: string; email: string; cancelled: boolean; dniOk: boolean;
  sent_at: string | null; send_error: string | null; used_at: string | null; used_door: string | null;
};
type Filter = 'all' | 'pending' | 'error' | 'in' | 'out';
type Msg = { text: string; bad?: boolean } | null;

const FILTERS: [Filter, string, (p: Person) => boolean][] = [
  ['all', 'Todos', () => true],
  ['out', 'Faltan', (p) => !p.used_at && !p.cancelled],
  ['in', 'Dentro', (p) => !!p.used_at],
  ['pending', 'Sin enviar', (p) => !p.sent_at && !p.cancelled],
  ['error', 'Con error', (p) => !!p.send_error],
];

async function readFile(f: File) {
  const buf = await f.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf); // CSV guardado por Excel en español
  }
}
const status = (p: Person): [string, string] =>
  p.cancelled ? ['Anulada', 'off'] : p.used_at ? ['Dentro', 'in'] : p.send_error ? ['Error', 'err'] : p.sent_at ? ['Enviada', 'sent'] : ['Sin enviar', ''];

export default function PartyPanel({ id }: { id: number }) {
  const [party, setParty] = useState<Party | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<'add' | 'settings' | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [list, setList] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);

  const load = useCallback(async () => {
    const r = await api<{ people: Person[]; party: Party }>(`/api/attendees?event=${id}`, undefined, 'GET');
    setPeople(r.people);
    setParty(r.party);
  }, [id]);

  useEffect(() => {
    load().catch((e) => setMsg({ text: e.message, bad: true }));
    const t = setInterval(() => { if (document.visibilityState === 'visible') load().catch(() => {}); }, 15_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!progress) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await load();
      if (ok) setMsg({ text: ok });
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!party) return <main className="wide"><p>{msg?.text ?? 'Cargando…'}</p>{msg && <a href="/panel">Volver a tus fiestas</a>}</main>;

  async function importList() {
    let added = 0;
    let bad: string[] = [];
    const ok = await run(async () => {
      const r = await api<{ added: number; problems: string[] }>('/api/attendees', { eventId: id, text: list });
      added = r.added;
      bad = r.problems;
    });
    if (!ok) return;
    setProblems(bad);
    setList('');
    setMsg({ text: `${added} ${added === 1 ? 'persona añadida' : 'personas añadidas'}.` });
    if (!bad.length) setSheet(null);
  }

  async function sendAll(ids: number[]) {
    if (!confirm(`Se van a enviar ${ids.length} ${ids.length === 1 ? 'entrada' : 'entradas'} por correo. ¿Seguimos?`)) return;
    stop.current = false;
    setMsg(null);
    let failed = 0;
    let streak = 0;
    let done = 0;
    let lastError = '';
    setProgress({ done, total: ids.length, failed });
    for (const pid of ids) {
      if (stop.current) break;
      try {
        await api('/api/send', { eventId: id, id: pid, onlyPending: true });
        streak = 0;
      } catch (e) {
        failed++;
        streak++;
        lastError = (e as Error).message;
      }
      setProgress({ done: ++done, total: ids.length, failed });
      if (streak >= 3) break; // clave mal puesta o límite diario: no insistir
      await new Promise((r) => setTimeout(r, 400));
    }
    setProgress(null);
    await load().catch(() => {});
    setMsg(failed
      ? { text: `${done - failed} enviadas y ${failed} con error${streak >= 3 ? '. Envío detenido' : ''}. Último error: ${lastError}`, bad: true }
      : { text: `${done} de ${ids.length} entradas enviadas.` });
  }

  function danger(mode: 'reset' | 'delete') {
    const what = mode === 'reset' ? 'Todas las entradas de esta fiesta volverán a estar sin usar.' : 'Se borrará la fiesta con toda su gente y sus QR dejarán de valer. No se puede deshacer.';
    const c = prompt(`${what}\nEscribe BORRAR para confirmar.`);
    if (c === null) return;
    const call = () => api('/api/events', { id, mode, confirm: c.trim().toUpperCase() }, 'DELETE');
    if (mode === 'reset') void run(call, 'Todas las entradas están sin usar.').then((ok) => ok && setSheet(null));
    else call().then(() => { location.href = '/panel'; }, (e) => setMsg({ text: e.message, bad: true }));
  }

  const active = people.filter((p) => !p.cancelled);
  const pending = active.filter((p) => !p.sent_at);
  const inside = people.filter((p) => p.used_at);
  const sent = people.some((p) => p.sent_at);
  const s = search.trim().toLowerCase();
  const shown = people
    .filter(FILTERS.find((f) => f[0] === filter)![2])
    .filter((p) => !s || `${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s));
  const current = people.find((p) => p.id === openId);
  const note = msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>;

  return (
    <main className="wide party" style={{ '--c': party.color, '--ink': ink(party.color) } as React.CSSProperties}>
      <header className="bar">
        <a href="/panel">Tus fiestas</a>
        <nav>
          <button className="link" onClick={() => { setMsg(null); setSheet('settings'); }}>Ajustes</button>
          <a href="/puerta">Escáner</a>
        </nav>
      </header>

      <section className="hero">
        <Cover party={party} />
        <div>
          <h1 className="display">{party.name}</h1>
          <p>{when(party.starts, party.ends)}{party.place && <><br />{party.place}</>}</p>
          <p className="count"><b>{inside.length}</b> de {active.length} dentro</p>
          <div className="meter"><i style={{ width: `${active.length ? Math.min(100, (inside.length / active.length) * 100) : 0}%` }} /></div>
        </div>
      </section>

      {!sheet && !current && note}
      {!party.starts && <p className="error">Falta la fecha. Ponla en Ajustes: sin ella no se pueden enviar ni validar entradas.</p>}

      <div className="acts">
        {progress ? (
          <>
            <span role="status">Enviando {progress.done} de {progress.total}{progress.failed ? ` (${progress.failed} con error)` : ''}. No cierres esta página.</span>
            <button onClick={() => { stop.current = true; }}>Parar</button>
          </>
        ) : (
          <>
            {pending.length > 0 && party.starts && (
              <button className="main" disabled={busy} onClick={() => sendAll(pending.map((p) => p.id))}>Enviar {pending.length} {pending.length === 1 ? 'entrada' : 'entradas'}</button>
            )}
            <button className={people.length ? '' : 'main'} onClick={() => { setProblems([]); setMsg(null); setSheet('add'); }}>Añadir personas</button>
          </>
        )}
      </div>

      {people.length > 0 && (
        <div className="tools">
          <input type="search" aria-label="Buscar" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="chips">
            {FILTERS.map(([k, label, fn]) => {
              const n = people.filter(fn).length;
              return (k !== 'error' || n > 0) && <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {n}</button>;
            })}
          </div>
        </div>
      )}

      <ul className="people">
        {shown.map((p) => {
          const [label, cls] = status(p);
          return (
            <li key={p.id}>
              <button onClick={() => { setMsg(null); setOpenId(p.id); }}>
                <span className="data"><b>{p.name}</b><span>{p.dni}{!p.dniOk && <em> revisar</em>}</span></span>
                <span className={`st ${cls}`}>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {people.length === 0 && <p className="empty">Todavía no hay nadie en la lista.</p>}
      {people.length > 0 && shown.length === 0 && <p className="empty">Nadie coincide con ese filtro.</p>}

      {sheet === 'add' && (
        <Sheet title="Añadir personas" onClose={() => setSheet(null)}>
          <p>Pega las columnas desde Excel o sube un CSV: nombre, DNI y correo.</p>
          <textarea rows={7} aria-label="Lista de personas" value={list} onChange={(e) => setList(e.target.value)} placeholder={'Ana Pérez López;12345678Z;ana@correo.es'} />
          <div className="row">
            <button className="main" disabled={busy || !list.trim()} onClick={importList}>Añadir a la lista</button>
            <label className="file">Subir CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setList(await readFile(f));
              e.target.value = '';
            }} /></label>
          </div>
          {note}
          {problems.length > 0 && <ul className="problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </Sheet>
      )}

      {sheet === 'settings' && (
        <Sheet title="Ajustes de la fiesta" onClose={() => setSheet(null)}>
          {sent && <p className="hint">Las entradas ya enviadas llevan los datos de ese momento. Si cambias la fecha o el lugar, avisa a tu gente: su QR sigue valiendo para la fecha nueva.</p>}
          <PartyForm party={party} onSaved={() => { void run(async () => {}, 'Cambios guardados.'); setSheet(null); }} />
          <form className="part" onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/send', { eventId: id, test: testTo }), `Prueba enviada a ${testTo}. Su QR no vale para entrar.`); }}>
            <label>Ver cómo queda la entrada<input type="email" required placeholder="Tu correo" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></label>
            <button disabled={busy}>Enviarme una prueba</button>
          </form>
          {note}
          <div className="part danger">
            <a href={`/api/export?event=${id}`} download>Descargar lista en CSV</a>
            <button className="link" onClick={() => danger('reset')}>Poner todas las entradas sin usar</button>
            <button className="link bad" onClick={() => danger('delete')}>Borrar la fiesta y sus datos</button>
          </div>
        </Sheet>
      )}

      {current && <PersonSheet key={current.id} p={current} eventId={id} dated={!!party.starts} busy={busy || !!progress} run={run} note={note} onClose={() => setOpenId(null)} />}
    </main>
  );
}

function PersonSheet({ p, eventId, dated, busy, run, note, onClose }: {
  p: Person; eventId: number; dated: boolean; busy: boolean; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>; note: React.ReactNode; onClose: () => void;
}) {
  const [v, setV] = useState({ name: p.name, dni: p.dni, email: p.email });
  const changed = v.name !== p.name || v.dni !== p.dni || v.email !== p.email;
  const act = (action: string, ok: string) => run(() => api('/api/attendees', { id: p.id, action }, 'PATCH'), ok);
  return (
    <Sheet title={p.name} onClose={onClose}>
      <p>
        {p.cancelled ? 'Entrada anulada.' : p.used_at ? `Entró el ${hour(p.used_at)}, ${p.used_door}.` : p.send_error ? `No se pudo enviar: ${p.send_error}` : p.sent_at ? `Entrada enviada el ${hour(p.sent_at)}.` : 'Entrada sin enviar.'}
        {!p.dniOk && ' La letra del DNI no cuadra; si es un pasaporte, es normal.'}
      </p>
      {note}
      <div className="row">
        {!p.cancelled && dated && (
          <button className="main" disabled={busy} onClick={() => (!p.sent_at || confirm(`Se enviará un QR nuevo a ${p.email} y el anterior dejará de valer. ¿Seguimos?`)) && run(() => api('/api/send', { eventId, id: p.id }), `Enviada a ${p.email}.`)}>
            {p.sent_at ? 'Reenviar con QR nuevo' : 'Enviar entrada'}
          </button>
        )}
        {p.used_at && <button disabled={busy} onClick={() => confirm(`¿Dejar la entrada de ${p.name} sin usar? Podrá volver a entrar con su QR.`) && act('undo', 'Entrada sin usar otra vez.')}>Deshacer entrada</button>}
        {p.cancelled ? <button disabled={busy} onClick={() => act('restore', 'Entrada activa.')}>Reactivar</button> : <button disabled={busy} onClick={() => act('cancel', 'Entrada anulada.')}>Anular</button>}
      </div>
      <form className="part" onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/attendees', { action: 'edit', id: p.id, ...v }, 'PATCH'), 'Cambios guardados.'); }}>
        <label>Nombre<input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required /></label>
        <label>DNI<input value={v.dni} onChange={(e) => setV({ ...v, dni: e.target.value })} required /></label>
        <label>Correo<input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required /></label>
        {v.email !== p.email && <p className="hint">Al cambiar el correo, el QR anterior deja de valer y tendrás que enviar el nuevo.</p>}
        <button disabled={busy || !changed}>Guardar cambios</button>
      </form>
      <div className="part danger">
        <button className="link bad" disabled={busy} onClick={async () => { if (confirm(`¿Borrar a ${p.name}? Su QR dejará de valer.`) && (await run(() => api('/api/attendees', { id: p.id }, 'DELETE'), 'Persona borrada.'))) onClose(); }}>Borrar persona</button>
      </div>
    </Sheet>
  );
}
