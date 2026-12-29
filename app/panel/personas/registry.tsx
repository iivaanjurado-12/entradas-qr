'use client';
import { ArrowLeft, CalendarPlus, Check, Download, Send, Trash2, UserMinus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Sending, useSender } from '@/components/sender';
import SendChoice from '@/components/send-choice';
import Status from '@/components/status';
import Sheet from '@/components/sheet';
import { api, nameList } from '@/lib/client';
import { longDate } from '@/lib/dates';
import type { Party } from '@/lib/events';
import type { Known, Ticket, Visit } from '@/lib/registry';

type Mail = 'all' | 'sent' | 'pending' | 'error';
type Msg = { text: string; bad?: boolean } | null;
type Sender = ReturnType<typeof useSender>;

const MAIL: [Mail, string, (t: Ticket) => boolean][] = [
  ['all', 'Todas', () => true],
  ['pending', 'Sin enviar', (t) => !t.sent],
  ['sent', 'Enviado', (t) => t.sent],
  ['error', 'Con error', (t) => !!t.error],
];
const howMany = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
const status = (t: Ticket): [string, string] =>
  t.cancelled ? ['Anulada', 'off'] : t.used ? ['Entró', 'in'] : t.error ? ['Error al enviar', 'err'] : t.sent ? ['Enviado', 'sent'] : ['Sin enviar', ''];

export default function Registry() {
  const [people, setPeople] = useState<Known[] | null>(null);
  const [parties, setParties] = useState<Party[]>([]);
  const [search, setSearch] = useState('');
  const [party, setParty] = useState(0); // 0: todas, -1: en ninguna
  const [mail, setMail] = useState<Mail>('all');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [openId, setOpenId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'add' | 'send' | 'delete' | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const sender = useSender();

  const load = useCallback(async () => {
    const r = await api<{ people: Known[]; parties: Party[] }>('/api/people', undefined, 'GET');
    setPeople(r.people);
    setParties(r.parties);
  }, []);
  useEffect(() => { load().catch((e) => setMsg({ text: e.message, bad: true })); }, [load]);

  if (!people) return <main className="wide"><p className="empty">{msg?.text ?? 'Cargando…'}</p></main>;

  const past = new Set(parties.filter((p) => p.past).map((p) => p.id));
  const next = parties.filter((p) => !p.past);
  const current = parties.find((p) => p.id === party);
  const s = search.trim().toLowerCase();
  const inParty = people.filter((p) => {
    if (s && !`${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s)) return false;
    return party === 0 || (party === -1 ? !p.tickets.length : p.tickets.some((t) => t.event === party));
  });
  // Sin fiesta elegida, el estado del correo mira solo las fiestas que no han pasado.
  const byMail = (k: Mail) => inParty.filter((p) => k === 'all' || p.tickets.some((t) => !t.cancelled && (party > 0 ? t.event === party : !past.has(t.event)) && MAIL.find((m) => m[0] === k)![2](t)));
  const shown = byMail(mail);
  const chosen = people.filter((p) => picked.has(p.id));
  const all = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const open = people.find((p) => p.id === openId);

  const toggle = (ids: number[], on: boolean) => {
    const n = new Set(picked);
    ids.forEach((i) => (on ? n.add(i) : n.delete(i)));
    setPicked(n);
  };
  async function sendMany(eventId: number, ids: number[], onlyPending: boolean) {
    setSheet(null);
    setMsg(null);
    const r = await sender.send(eventId, ids, onlyPending);
    await load().catch(() => {});
    setPicked(new Set());
    setMsg(r);
  }
  async function addTo(p: Party, typeId?: number) {
    setSheet(null);
    try {
      const r = await api<{ added: number }>('/api/attendees', { eventId: p.id, personIds: chosen.map((c) => c.id), typeId });
      await load();
      const already = chosen.length - r.added;
      // Se quedan elegidas y con la fiesta puesta: el siguiente paso natural es enviarles la entrada.
      setParty(p.id);
      setMail('all');
      setSearch('');
      setMsg({ text: `${howMany(r.added)} en ${p.name}.${already ? ` ${already} ya ${already === 1 ? 'estaba' : 'estaban'}.` : ''}` });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
  }

  async function bulk(url: string, ids: number[], ok: (n: number) => string) {
    setSheet(null);
    try {
      const r = await api<{ done: number }>(url, { ids }, 'DELETE');
      setPicked(new Set());
      setMsg({ text: ok(r.done) });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
    await load().catch(() => {});
  }
  const here = current ? chosen.flatMap((c) => c.tickets.filter((t) => t.event === current.id).map((t) => t.id)) : [];

  return (
    <main className={`wide ${picked.size || sender.progress ? 'with-dock' : ''}`}>
      <header className="bar">
        <a href="/panel"><ArrowLeft />Tus fiestas</a>
        <nav>{people.length > 0 && <a href="/api/export?people=1" download><Download />Descargar CSV</a>}</nav>
      </header>
      <h1 className="display top">Personas</h1>
      <p className="hint">{howMany(people.length)} en tu registro. Se guardan aunque borres la fiesta.</p>

      {people.length > 0 && (
        <div className="filters">
          <input type="search" aria-label="Buscar" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label>Fiesta
            <select value={party} onChange={(e) => { const v = Number(e.target.value); setParty(v); if (v === -1) setMail('all'); }}>
              <option value={0}>Todas las fiestas</option>
              {next.map((p) => <option key={p.id} value={p.id}>{p.name}{p.starts ? `, ${longDate(p.starts)}` : ''}</option>)}
              {parties.filter((p) => p.past).reverse().map((p) => <option key={p.id} value={p.id}>{p.name} (pasada)</option>)}
              <option value={-1}>En ninguna fiesta</option>
            </select>
          </label>
          {party !== -1 && (
            <div className="chips" role="group" aria-label="Correo">
              {MAIL.map(([k, label]) => {
                const n = byMail(k).length;
                return (k !== 'error' || n > 0 || mail === k) && <button key={k} aria-pressed={mail === k} onClick={() => setMail(k)}>{label} {n}</button>;
              })}
            </div>
          )}
        </div>
      )}
      {msg && !open && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}

      {shown.length > 0 && (
        <label className="pick-all"><input type="checkbox" checked={all} onChange={() => toggle(shown.map((p) => p.id), !all)} />Elegir {shown.length === 1 ? 'a la única' : `a las ${shown.length}`}</label>
      )}
      <ul className="people picking">
        {shown.map((p) => {
          const t = p.tickets.find((x) => x.event === party);
          const [label, cls] = t ? status(t) : [`${p.parties} ${p.parties === 1 ? 'fiesta' : 'fiestas'}`, 'none'];
          return (
            <li key={p.id}>
              <input type="checkbox" aria-label={`Elegir a ${p.name}`} checked={picked.has(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />
              <button onClick={() => { setMsg(null); setOpenId(p.id); }}>
                <span className="data"><b>{p.name}</b><span>{p.dni}</span></span>
                <Status cls={cls} label={label} />
              </button>
            </li>
          );
        })}
      </ul>
      {!people.length && <p className="empty">Todavía no hay nadie. El registro se llena solo al añadir gente a tus fiestas.</p>}
      {people.length > 0 && !shown.length && <p className="empty">Nadie coincide con esos filtros.</p>}

      {sender.progress ? <div className="dock"><Sending sender={sender} /></div> : picked.size > 0 && (
        <div className="dock tools-dock">
          <span>{picked.size} {picked.size === 1 ? 'elegida' : 'elegidas'} <button className="link" onClick={() => setPicked(new Set())}><X />Desmarcar</button></span>
          <button onClick={() => setSheet('send')}><Send />Enviar QR</button>
          <button onClick={() => setSheet('add')}><CalendarPlus />Añadir a fiesta</button>
          <button className="bad" onClick={() => setSheet('delete')}><Trash2 />Eliminar</button>
        </div>
      )}

      {sheet === 'add' && (
        <Sheet title={`Añadir ${howMany(chosen.length)}`} onClose={() => setSheet(null)}>
          {next.length ? <div className="choose">{next.map((p) => (
            <div key={p.id}>
              <b>{p.name}</b><span>{p.starts ? longDate(p.starts) : 'Sin fecha'}</span>
              <div className="row">{p.types.map((x) => <button key={x.id} onClick={() => void addTo(p, x.id)}><i className="dot" style={{ background: x.color }} />{x.name}</button>)}</div>
            </div>
          ))}</div> : <p>No tienes ninguna fiesta próxima. Crea una primero.</p>}
        </Sheet>
      )}
      {sheet === 'send' && <SendSheet chosen={chosen} parties={next} initial={current && !current.past ? current.id : null} onClose={() => setSheet(null)} onSend={sendMany} />}
      {sheet === 'delete' && (
        <Sheet title={`Eliminar ${howMany(chosen.length)}`} onClose={() => setSheet(null)}>
          {current && here.length > 0 && (
            <div className="again">
              <button onClick={() => confirm(`¿Quitar a ${howMany(here.length)} de ${current.name}? ${nameList(chosen.filter((c) => c.tickets.some((t) => t.event === current.id)).map((c) => c.name))}.\nSus QR dejarán de valer.`) && void bulk('/api/attendees', here, (n) => `${howMany(n)} fuera de ${current.name}. Siguen en tu registro.`)}><UserMinus />Quitar solo de {current.name}</button>
              <p className="hint">Sus QR de esa fiesta dejan de valer. Siguen en tu registro.</p>
            </div>
          )}
          <p>{nameList(chosen.map((c) => c.name))}.</p>
          <div className="again">
            <button className="bad" onClick={() => {
              const c = prompt(`Se borrará a ${howMany(chosen.length)} de tu registro y de todas las fiestas, con su historial, y sus QR dejarán de valer: ${nameList(chosen.map((c) => c.name))}.\nNo se puede deshacer. Escribe BORRAR para confirmar.`);
              if (c === null) return;
              if (c.trim().toUpperCase() !== 'BORRAR') { setSheet(null); setMsg({ text: 'No se ha borrado a nadie: había que escribir BORRAR.', bad: true }); return; }
              void bulk('/api/people', chosen.map((p) => p.id), (n) => `${howMany(n)} fuera de tu registro y de todas las fiestas.`);
            }}><Trash2 />Borrar del registro y de todas las fiestas</button>
            <p className="hint">Se borran sus datos y su historial. No se puede deshacer.</p>
          </div>
        </Sheet>
      )}
      {open && (
        <PersonFile key={open.id} p={open} parties={parties} sender={sender} reload={load} onClose={() => setOpenId(null)}
          onDeleted={() => { setOpenId(null); toggle([open.id], false); setMsg({ text: `${open.name} ya no está en tu registro.` }); void load(); }} />
      )}
    </main>
  );
}

/** Separa a quien aún no tiene la entrada de quien ya la tiene, porque reenviar anula el QR anterior. */
function SendSheet({ chosen, parties, initial, onClose, onSend }: {
  chosen: Known[]; parties: Party[]; initial: number | null; onClose: () => void; onSend: (eventId: number, ids: number[], onlyPending: boolean) => void;
}) {
  const [id, setId] = useState(initial ?? (parties.length === 1 ? parties[0].id : 0));
  const party = parties.find((p) => p.id === id);
  const tickets = chosen.map((c) => c.tickets.find((t) => t.event === id)).filter((t): t is Ticket => !!t);
  const missing = chosen.length - tickets.length;
  return (
    <Sheet title="Enviar QR" onClose={onClose}>
      {!parties.length ? <p>No tienes ninguna fiesta próxima.</p> : (
        <label>Fiesta
          <select value={id} onChange={(e) => setId(Number(e.target.value))}>
            {!id && <option value={0}>Elige la fiesta</option>}
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.starts ? `, ${longDate(p.starts)}` : ''}</option>)}
          </select>
        </label>
      )}
      {party && !party.starts && <p className="error">Esa fiesta no tiene fecha. Ponla en sus ajustes para poder enviar.</p>}
      {party?.starts && (
        <>
          <SendChoice tickets={tickets.map((t) => ({ id: t.id, sent: t.sent, closed: t.cancelled || !!t.used }))} onSend={(ids, onlyPending) => onSend(id, ids, onlyPending)} />
          {missing > 0 && <p className="hint">{howMany(missing)} no {missing === 1 ? 'está' : 'están'} en esta fiesta. Usa antes Añadir a fiesta.</p>}
        </>
      )}
    </Sheet>
  );
}

function PersonFile({ p, parties, sender, reload, onClose, onDeleted }: {
  p: Known; parties: Party[]; sender: Sender; reload: () => Promise<void>; onClose: () => void; onDeleted: () => void;
}) {
  const [v, setV] = useState({ name: p.name, dni: p.dni, email: p.email });
  const [gone, setGone] = useState<Visit[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ visits: Visit[] }>(`/api/people?id=${p.id}`, undefined, 'GET').then((r) => setGone(r.visits.filter((x) => x.deleted)), () => {});
  }, [p.id]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ text: ok });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
    await reload().catch(() => {});
    setBusy(false);
  }
  const changed = v.name !== p.name || v.dni !== p.dni || v.email !== p.email;
  const renews = v.email !== p.email && p.tickets.some((t) => t.sent && !t.used && !parties.find((x) => x.id === t.event)?.past);
  const mine = parties.filter((x) => p.tickets.some((t) => t.event === x.id));
  const free = parties.filter((x) => !x.past && !mine.includes(x));
  const locked = busy || !!sender.progress;

  return (
    <Sheet title={p.name} onClose={onClose}>
      {msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/people', { id: p.id, ...v }, 'PATCH'), 'Datos guardados en el registro y en sus fiestas.'); }}>
        <label>Nombre<input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required /></label>
        <label>DNI<input value={v.dni} onChange={(e) => setV({ ...v, dni: e.target.value })} required /></label>
        <label>Correo<input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required /></label>
        {renews && <p className="hint">Al cambiar el correo, los QR que tenía dejan de valer. Tendrás que enviarle la entrada otra vez.</p>}
        <button className={changed ? 'main' : ''} disabled={locked || !changed}><Check />Guardar datos</button>
      </form>

      <section className="part">
        <h3>Sus fiestas</h3>
        <ul className="visits">
          {mine.map((x) => {
            const t = p.tickets.find((y) => y.event === x.id)!;
            const [label, cls] = x.past && !t.used && !t.cancelled ? ['No entró', 'none'] : status(t);
            return (
              <li key={x.id}>
                <span><b>{x.name}</b>{x.starts ? longDate(x.starts) : 'Sin fecha'}{t.type && `, ${t.type}`}{t.reviewed_by && <span>Aprobada por {t.reviewed_by}</span>}<Status cls={cls} label={label} /></span>
                {!x.past && (
                  <span className="do">
                    {!t.used && !t.cancelled && x.starts && (
                      <button disabled={locked} onClick={() => (!t.sent || confirm(`Se enviará un QR nuevo a ${p.email} y el anterior dejará de valer. ¿Seguimos?`)) && run(() => api('/api/send', { eventId: x.id, id: t.id }), `Entrada de ${x.name} enviada a ${p.email}.`)}><Send />{t.sent ? 'Volver a enviar' : 'Enviar'}</button>
                    )}
                    <button className="link bad" disabled={locked} aria-label={`Quitar de ${x.name}`} onClick={() => confirm(`¿Quitar a ${p.name} de ${x.name}? Su QR dejará de valer.`) && run(() => api('/api/attendees', { ids: [t.id] }, 'DELETE'), `Quitada de ${x.name}.`)}><UserMinus />Quitar</button>
                  </span>
                )}
              </li>
            );
          })}
          {gone.map((x, i) => <li key={`g${i}`}><span><b>{x.party}</b>{x.starts ? longDate(x.starts) : 'Sin fecha'}{x.type && `, ${x.type}`}, fiesta borrada{x.reviewed_by && <span>Aprobada por {x.reviewed_by}</span>}<Status cls={x.entered_at ? 'in' : 'none'} label={x.entered_at ? 'Entró' : 'No entró'} /></span></li>)}
          {!mine.length && !gone.length && <li>No está en ninguna fiesta.</li>}
        </ul>
        {free.length > 0 && (
          <label>Añadir a otra fiesta
            <select value={0} disabled={locked} onChange={(e) => {
              const [party, type] = e.target.value.split(':').map(Number);
              const x = free.find((y) => y.id === party);
              if (x) void run(() => api('/api/attendees', { eventId: x.id, personIds: [p.id], typeId: type }), `En la lista de ${x.name}. Falta enviarle la entrada.`);
            }}>
              <option value={0}>Elige la fiesta</option>
              {free.map((x) => (
                <optgroup key={x.id} label={`${x.name}${x.starts ? `, ${longDate(x.starts)}` : ''}`}>
                  {x.types.map((y) => <option key={y.id} value={`${x.id}:${y.id}`}>{x.name}: {y.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        )}
      </section>

      <div className="part danger">
        <button className="link bad" disabled={locked} onClick={() => {
          if (confirm(`¿Borrar a ${p.name} del todo? Desaparecerá de tu registro y de todas las fiestas, y sus QR dejarán de valer. No se puede deshacer.`)) api('/api/people', { ids: [p.id] }, 'DELETE').then(onDeleted, (e) => setMsg({ text: e.message, bad: true }));
        }}><Trash2 />Borrar del registro y de todas las fiestas</button>
      </div>
    </Sheet>
  );
}
