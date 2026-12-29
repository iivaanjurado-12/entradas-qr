'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, hour } from '@/lib/client';

type Person = {
  id: number; name: string; dni: string; email: string; cancelled: boolean; dniOk: boolean;
  sent_at: string | null; send_error: string | null; used_at: string | null; used_door: string | null;
};
type Ev = { name: string; date: string; place: string; message: string };
type Filter = 'all' | 'pending' | 'error' | 'in' | 'out';

const FILTERS: [Filter, string, (p: Person) => boolean][] = [
  ['all', 'Todos', () => true],
  ['pending', 'Sin enviar', (p) => !p.sent_at && !p.cancelled],
  ['error', 'Con error', (p) => !!p.send_error],
  ['in', 'Han entrado', (p) => !!p.used_at],
  ['out', 'Faltan', (p) => !p.used_at && !p.cancelled],
];

async function readFile(f: File) {
  const buf = await f.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf); // CSV guardado por Excel en español
  }
}

export default function Panel() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [ev, setEv] = useState<Ev | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [list, setList] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [editing, setEditing] = useState<Person | null>(null);
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);

  const load = useCallback(async () => {
    const r = await api<{ people: Person[]; event: Ev }>('/api/attendees', undefined, 'GET');
    setPeople(r.people);
    setEv((old) => old ?? r.event);
  }, []);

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

  async function importList() {
    await run(async () => {
      const r = await api<{ added: number; problems: string[] }>('/api/attendees', { text: list });
      setProblems(r.problems);
      setList('');
      setTimeout(() => setMsg({ text: `${r.added} ${r.added === 1 ? 'persona añadida' : 'personas añadidas'}.` }));
    });
  }

  async function sendAll(ids: number[]) {
    if (!ev?.name) return setMsg({ text: 'Pon antes el nombre del evento y guárdalo.', bad: true });
    if (!confirm(`Se van a enviar ${ids.length} correos. ¿Seguimos?`)) return;
    stop.current = false;
    setMsg(null);
    let failed = 0;
    let streak = 0;
    let lastError = '';
    let done = 0;
    setProgress({ done, total: ids.length, failed });
    for (const id of ids) {
      if (stop.current) break;
      try {
        await api('/api/send', { id, onlyPending: true });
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
    setMsg(
      failed
        ? { text: `${done - failed} enviados y ${failed} con error${streak >= 3 ? '. Envío detenido' : ''}. Último error: ${lastError}`, bad: true }
        : { text: `${done} de ${ids.length} correos enviados.` },
    );
  }

  const act = (p: Person, action: string, ok: string) => run(() => api('/api/attendees', { id: p.id, action }, 'PATCH'), ok);

  function danger(mode: 'reset' | 'wipe') {
    const what = mode === 'reset' ? 'Todas las entradas volverán a estar sin usar.' : 'Se borrarán todas las personas y sus QR dejarán de valer. No se puede deshacer.';
    const c = prompt(`${what}\nEscribe BORRAR para confirmar.`);
    if (c !== null) void run(() => api('/api/event', { mode, confirm: c.trim().toUpperCase() }, 'DELETE'), 'Hecho.');
  }

  if (!people || !ev) return <main className="panel"><p>{msg?.text ?? 'Cargando…'}</p></main>;

  const active = people.filter((p) => !p.cancelled);
  const pending = active.filter((p) => !p.sent_at);
  const inside = people.filter((p) => p.used_at);
  const s = search.trim().toLowerCase();
  const shown = people
    .filter(FILTERS.find((f) => f[0] === filter)![2])
    .filter((p) => !s || `${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s));

  return (
    <main className="panel">
      <header className="bar">
        <strong>{ev.name || 'Entradas'}</strong>
        <nav>
          <a href="/puerta">Escáner</a>
          <button className="link" onClick={() => api('/api/logout').finally(() => { location.href = '/login?a=panel'; })}>Salir</button>
        </nav>
      </header>

      <p className="count"><b>{inside.length}</b> de {active.length} han entrado</p>
      <div className="meter"><i style={{ width: `${active.length ? Math.min(100, (inside.length / active.length) * 100) : 0}%` }} /></div>

      {msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}

      <div className="setup">
        <details open={!ev.name}>
          <summary>Evento y correo</summary>
          <form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/event', ev), 'Evento guardado.'); }}>
            <label>Nombre<input value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} required maxLength={120} /></label>
            <label>Fecha y hora<input value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} placeholder="Sábado 17 de enero, 22:00" maxLength={120} /></label>
            <label>Lugar<input value={ev.place} onChange={(e) => setEv({ ...ev, place: e.target.value })} maxLength={160} /></label>
            <label>Mensaje para el correo (opcional)<textarea rows={3} value={ev.message} onChange={(e) => setEv({ ...ev, message: e.target.value })} maxLength={1500} /></label>
            <button className="main" disabled={busy}>Guardar evento</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/send', { test: testTo }), `Prueba enviada a ${testTo}. Su QR no vale para entrar.`); }}>
            <label>Correo de prueba<input type="email" required value={testTo} onChange={(e) => setTestTo(e.target.value)} /></label>
            <button disabled={busy}>Enviar prueba</button>
          </form>
        </details>

        <details open={people.length === 0}>
          <summary>Añadir personas</summary>
          <p>Pega las columnas desde Excel o sube un CSV: nombre, DNI y correo.</p>
          <textarea rows={6} aria-label="Lista de personas" value={list} onChange={(e) => setList(e.target.value)} placeholder={'Ana Pérez López;12345678Z;ana@correo.es'} />
          <div className="row">
            <button className="main" disabled={busy || !list.trim()} onClick={importList}>Añadir a la lista</button>
            <label className="file">Subir CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setList(await readFile(f));
              e.target.value = '';
            }} /></label>
          </div>
          {problems.length > 0 && <ul className="problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </details>
      </div>

      <div className="send">
        {progress ? (
          <>
            <span>Enviando {progress.done} de {progress.total}{progress.failed ? ` (${progress.failed} con error)` : ''}. No cierres esta página.</span>
            <button onClick={() => { stop.current = true; }}>Parar</button>
          </>
        ) : (
          <button className="main" disabled={!pending.length || busy} onClick={() => sendAll(pending.map((p) => p.id))}>
            {pending.length ? `Enviar QR a ${pending.length} ${pending.length === 1 ? 'persona' : 'personas'}` : 'Todos los QR enviados'}
          </button>
        )}
      </div>

      <div className="tools">
        <input type="search" aria-label="Buscar" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="chips">
          {FILTERS.map(([k, label, fn]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {people.filter(fn).length}</button>
          ))}
        </div>
      </div>

      <ul className="people">
        {shown.map((p) => (
          <li key={p.id} className={p.cancelled ? 'off' : ''}>
            <div className="data">
              <b>{p.name}</b>
              <span>{p.dni}{!p.dniOk && <em title="La letra no cuadra o no es un DNI/NIE"> revisar</em>}</span>
              <span className="mail">{p.email}</span>
            </div>
            <div className="state">
              {p.cancelled ? 'Anulada' : p.used_at ? <span className="in">Entró {hour(p.used_at)}, {p.used_door}</span>
                : p.send_error ? <span className="err">Error: {p.send_error}</span>
                : p.sent_at ? `Enviada ${hour(p.sent_at)}` : 'Sin enviar'}
            </div>
            <details className="more">
              <summary>Opciones</summary>
              <div>
                <button onClick={() => setEditing(p)}>Editar</button>
                {!p.cancelled && <button disabled={busy || !!progress} onClick={() => (!p.sent_at || confirm(`Se enviará un QR nuevo a ${p.email} y el anterior dejará de valer. ¿Seguimos?`)) && run(() => api('/api/send', { id: p.id }), `Enviada a ${p.email}.`)}>{p.sent_at ? 'Reenviar con QR nuevo' : 'Enviar QR'}</button>}
                {p.used_at && <button onClick={() => confirm(`¿Dejar la entrada de ${p.name} sin usar? Podrá volver a entrar con su QR.`) && act(p, 'undo', 'Entrada sin usar otra vez.')}>Deshacer entrada</button>}
                {p.cancelled ? <button onClick={() => act(p, 'restore', 'Entrada activa.')}>Reactivar</button> : <button onClick={() => act(p, 'cancel', 'Entrada anulada.')}>Anular</button>}
                <button className="bad" onClick={() => confirm(`¿Borrar a ${p.name}? Su QR dejará de valer.`) && run(() => api('/api/attendees', { id: p.id }, 'DELETE'), 'Persona borrada.')}>Borrar</button>
              </div>
            </details>
          </li>
        ))}
      </ul>
      {people.length === 0 && <p>Todavía no hay nadie. Añade tu lista para empezar.</p>}
      {people.length > 0 && shown.length === 0 && <p>Nadie coincide con ese filtro.</p>}

      <footer>
        <a href="/api/export" download>Descargar CSV</a>
        <button className="link" onClick={() => danger('reset')}>Poner todas sin usar</button>
        <button className="link bad" onClick={() => danger('wipe')}>Borrar todos los datos</button>
      </footer>

      {editing && (
        <div className="modal" role="dialog" aria-label="Editar persona">
          <form onSubmit={async (e) => {
            e.preventDefault();
            const { id, name, dni, email } = editing;
            if (await run(() => api('/api/attendees', { action: 'edit', id, name, dni, email }, 'PATCH'), 'Cambios guardados.')) setEditing(null);
          }}>
            <label>Nombre<input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required /></label>
            <label>DNI<input value={editing.dni} onChange={(e) => setEditing({ ...editing, dni: e.target.value })} required /></label>
            <label>Correo<input type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} required /></label>
            <p>Si cambias el correo, el QR anterior deja de valer y tendrás que enviar el nuevo.</p>
            {msg?.bad && <p className="error">{msg.text}</p>}
            <div className="row"><button className="main" disabled={busy}>Guardar</button><button type="button" onClick={() => setEditing(null)}>Cancelar</button></div>
          </form>
        </div>
      )}
    </main>
  );
}
