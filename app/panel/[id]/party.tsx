'use client';
import { ArrowLeft, Ban, CalendarDays, ChartColumn, Check, HandCoins, TriangleAlert, ClipboardList, Clock, MapPin, Megaphone, RotateCcw, ScanQrCode, Send, Settings, Tag, Undo2, Upload, UserCheck, UserMinus, UserPlus, UserX, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import Cover from '@/components/cover';
import Promoters from '@/components/promoters';
import SendChoice from '@/components/send-choice';
import Status from '@/components/status';
import PartySettings from '@/components/party-settings';
import PickPeople from '@/components/pick-people';
import Sheet from '@/components/sheet';
import { Sending, useSender } from '@/components/sender';
import { api, hour, nameList } from '@/lib/client';
import { ink, when } from '@/lib/dates';
import type { Party } from '@/lib/events';
import { can, type Me } from '@/lib/perms';
import { drinksText, euros, kindText, METHODS, methodName, priceOf, type Method, type TicketType } from '@/lib/types';

type Person = {
  id: number; name: string; dni: string; email: string; cancelled: boolean; dniOk: boolean;
  sent_at: string | null; send_error: string | null; used_at: string | null; used_door: string | null; type_id: number | null;
  status: 'pending' | 'approved' | 'rejected'; promoter_id: number | null; known: { name: string; email: string } | null;
  reviewed_by: string | null; reviewed_at: string | null;
  paid_at: string | null; payment: { cents: number; method: string; by: string; at: string } | null;
};
type Alert = { id: number; kind: string; name: string; door: string; at: string; other_door: string | null; other_at: string | null };
const ALERT: Record<string, (a: Alert) => string> = {
  double: (a) => `Pasó dos veces con el mismo QR: por ${a.other_door ?? 'otra puerta'}, ${a.other_at ? hour(a.other_at) : ''}, y por ${a.door}, ${hour(a.at)}. Una de las dos puede ser otra persona.`,
  paid: (a) => `Ya había pagado y se le volvió a cobrar por ${a.door}, ${hour(a.at)}. Devuélvele uno de los dos pagos.`,
  cancelled: (a) => `Entró por ${a.door}, ${hour(a.at)}, con la entrada anulada o sin aprobar.`,
  old: (a) => `Entró por ${a.door}, ${hour(a.at)}, con un QR antiguo: después se le había enviado otro.`,
  gone: (a) => `Entró por ${a.door}, ${hour(a.at)}, pero ya la habías quitado de la fiesta.`,
};
type Filter = 'due' | 'all' | 'pending' | 'error' | 'in' | 'out' | 'review' | 'rejected';
type Msg = { text: string; bad?: boolean } | null;

const ok = (p: Person) => p.status === 'approved';
const FILTERS: [Filter, string, (p: Person) => boolean][] = [
  ['review', 'Por aprobar', (p) => p.status === 'pending'],
  ['all', 'Todos', ok],
  ['out', 'Faltan', (p) => ok(p) && !p.used_at && !p.cancelled],
  ['in', 'Dentro', (p) => !!p.used_at],
  ['pending', 'Sin enviar', (p) => ok(p) && !p.sent_at && !p.cancelled],
  ['error', 'Con error', (p) => ok(p) && !!p.send_error],
  ['rejected', 'Rechazadas', (p) => p.status === 'rejected'],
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
  p.status === 'pending' ? ['Por aprobar', 'wait'] : p.status === 'rejected' ? ['Rechazada', 'no'] : p.cancelled ? ['Anulada', 'off'] : p.used_at ? ['Dentro', 'in'] : p.send_error ? ['Error', 'err'] : p.sent_at ? ['Enviada', 'sent'] : ['Sin enviar', ''];

export default function PartyPanel({ id, me }: { id: number; me: Me }) {
  const [party, setParty] = useState<Party | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [type, setType] = useState(0);
  const [promoters, setPromoters] = useState<{ id: number; name: string }[]>([]);
  const [promoter, setPromoter] = useState(0);
  const [newType, setNewType] = useState(0);
  const [sheet, setSheet] = useState<'add' | 'settings' | 'send' | 'type' | 'review' | 'promoters' | 'pay' | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [openId, setOpenId] = useState<number | null>(null);
  const [list, setList] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const sender = useSender();
  const { progress } = sender;
  const [from, setFrom] = useState<'list' | 'registry'>('list');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api<{ people: Person[]; party: Party; promoters: { id: number; name: string }[]; alerts: Alert[] }>(`/api/attendees?event=${id}`, undefined, 'GET');
    setPeople(r.people);
    setParty(r.party);
    setPromoters(r.promoters);
    setAlerts(r.alerts);
  }, [id]);

  useEffect(() => {
    load().catch((e) => setMsg({ text: e.message, bad: true }));
    const t = setInterval(() => { if (document.visibilityState === 'visible') load().catch(() => {}); }, 15_000);
    return () => clearInterval(t);
  }, [load]);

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

  async function add(body: { text: string } | { personIds: number[] }) {
    let added = 0;
    let bad: string[] = [];
    const ok = await run(async () => {
      const r = await api<{ added: number; problems: string[] }>('/api/attendees', { eventId: id, typeId: newType || undefined, ...body });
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
    setMsg(null);
    const result = await sender.send(id, ids, true);
    await load().catch(() => {});
    setMsg(result);
  }

  const active = people.filter((p) => ok(p) && !p.cancelled);
  const pending = active.filter((p) => !p.sent_at);
  const inside = people.filter((p) => p.used_at);
  const s = search.trim().toLowerCase();
  const typeOf = (p: Person) => party.types.find((x) => x.id === p.type_id);
  /** Lo que le falta por pagar, en céntimos. */
  const due = (p: Person) => (ok(p) && !p.cancelled && !p.paid_at ? priceOf(typeOf(p)) : 0);
  const ofType = people.filter((p) => (!type || p.type_id === type) && (!promoter || p.promoter_id === promoter));
  const waiting = people.filter((p) => p.status === 'pending').length;
  const from_ = (p: Person) => promoters.find((x) => x.id === p.promoter_id)?.name;
  const shown = ofType
    .filter(filter === 'due' ? due : FILTERS.find((f) => f[0] === filter)![2])
    .filter((p) => !s || `${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s));
  const chosen = people.filter((p) => picked.has(p.id));
  const selectable = can(me, 'edit') || can(me, 'send') || can(me, 'approve');
  const all = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const howMany = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
  const toggle = (ids: number[], on: boolean) => {
    const n = new Set(picked);
    ids.forEach((i) => (on ? n.add(i) : n.delete(i)));
    setPicked(n);
  };
  /** Una sola llamada para todas las elegidas. */
  async function bulk(method: 'PUT' | 'DELETE', body: object, ok: (n: number) => string) {
    let n = 0;
    setSheet(null);
    if (!(await run(async () => { n = (await api<{ done: number }>('/api/attendees', { eventId: id, ids: chosen.map((p) => p.id), ...body }, method)).done; }))) return;
    setPicked(new Set());
    setMsg({ text: ok(n) });
  }
  async function sendPicked(ids: number[], onlyPending: boolean) {
    setSheet(null);
    setMsg(null);
    const result = await sender.send(id, ids, onlyPending);
    await load().catch(() => {});
    setPicked(new Set());
    setMsg(result);
  }
  const unapproved = chosen.filter((p) => p.status !== 'approved');
  /** Aprobar solo a quien lo necesita y, si se pide, enviarle el QR a continuación. */
  async function approve(send: boolean) {
    const ids = unapproved.map((p) => p.id);
    setSheet(null);
    if (!(await run(() => api('/api/attendees', { eventId: id, ids, action: 'approve' }, 'PUT')))) return;
    if (send) return sendPicked(ids, true);
    setPicked(new Set());
    setMsg({ text: `${howMany(ids.length)} con la entrada aprobada. Falta enviarles el QR.` });
  }
  const allOff = chosen.length > 0 && chosen.every((p) => p.cancelled);
  const current = people.find((p) => p.id === openId);
  const note = msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>;

  return (
    <main className={`wide party ${picked.size ? 'with-dock' : ''}`} style={{ '--c': party.color, '--ink': ink(party.color) } as React.CSSProperties}>
      <header className="bar">
        <a href="/panel"><ArrowLeft />Tus fiestas</a>
        <nav>
          {me.owner && <a href={`/panel/${id}/estadisticas`} aria-label="Estadísticas" title="Estadísticas"><ChartColumn /></a>}
          {me.owner && <button className="link" onClick={() => { setMsg(null); setSheet('settings'); }}><Settings />Ajustes</button>}
          {can(me, 'scan') && <a href="/puerta"><ScanQrCode />Escáner</a>}
        </nav>
      </header>

      <section className="hero">
        <Cover party={party} />
        <div>
          <h1 className="display">{party.name}</h1>
          <p className="ico"><CalendarDays />{when(party.starts, party.ends)}</p>
          {party.place && <p className="ico"><MapPin />{party.place}</p>}
          <p className="count"><b>{inside.length}</b> de {active.length} dentro</p>
          <div className="meter"><i style={{ width: `${active.length ? Math.min(100, (inside.length / active.length) * 100) : 0}%` }} /></div>
        </div>
      </section>

      {!sheet && !current && note}
      {!party.starts && <p className="error">Falta la fecha. Ponla en Ajustes: sin ella no se pueden enviar ni validar entradas.</p>}

      {alerts.length > 0 && (
        <section className="alerts" aria-label="Avisos de la puerta">
          <h2><TriangleAlert />{alerts.length === 1 ? 'Un aviso de la puerta' : `${alerts.length} avisos de la puerta`}</h2>
          <p>Pasó mientras un móvil validaba sin conexión.</p>
          <ul>{alerts.map((a) => (
            <li key={a.id}><span><b>{a.name}</b>{(ALERT[a.kind] ?? (() => ''))(a)}</span><button disabled={busy} onClick={() => void run(() => api('/api/alerts', { id: a.id }, 'DELETE'))}><Check />Visto</button></li>
          ))}</ul>
        </section>
      )}
      {waiting > 0 && filter !== 'review' && (
        <button className="waiting" onClick={() => { setFilter('review'); setType(0); setPromoter(0); setSearch(''); }}><Clock /><span><b>{howMany(waiting)} por aprobar</b>Míralas y decide quién entra.</span></button>
      )}

      <div className="acts">
        {progress ? (
          <Sending sender={sender} />
        ) : (
          <>
            {pending.length > 0 && party.starts && !party.past && can(me, 'send') && (
              <button className="main" disabled={busy} onClick={() => sendAll(pending.map((p) => p.id))}><Send />Enviar {pending.length} {pending.length === 1 ? 'entrada' : 'entradas'}</button>
            )}
            {can(me, 'edit') && <button className={people.length ? '' : 'main'} onClick={() => { setProblems([]); setMsg(null); setSheet('add'); }}><UserPlus />Añadir personas</button>}
            {me.owner && <button onClick={() => { setMsg(null); setSheet('promoters'); }}><Megaphone />RRPP</button>}
          </>
        )}
      </div>

      {people.length > 0 && (
        <div className="tools">
          {party.types.length > 1 && (
            <div className="types" role="group" aria-label="Tipo de entrada">
              {party.types.map((x) => (
                <button key={x.id} aria-pressed={type === x.id} onClick={() => setType(type === x.id ? 0 : x.id)}>
                  <i className="dot" style={{ background: x.color }} /><span><b>{x.name}</b>{x.inside} de {x.total} dentro</span>
                </button>
              ))}
            </div>
          )}
          <input type="search" aria-label="Buscar" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />
          {promoters.length > 0 && (
            <label className="by">RRPP
              <select value={promoter} onChange={(e) => setPromoter(Number(e.target.value))}>
                <option value={0}>Todas las personas</option>
                {promoters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
          <div className="chips">
            {FILTERS.map(([k, label, fn]) => {
              const n = ofType.filter(fn).length;
              return (!['error', 'review', 'rejected'].includes(k) || n > 0 || filter === k) && <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {n}</button>;
            })}
            {(ofType.some(due) || filter === 'due') && <button aria-pressed={filter === 'due'} onClick={() => setFilter('due')}>Por cobrar {ofType.filter(due).length}</button>}
          </div>
        </div>
      )}

      {selectable && shown.length > 0 && (
        <label className="pick-all"><input type="checkbox" checked={all} onChange={() => toggle(shown.map((p) => p.id), !all)} />Elegir {shown.length === 1 ? 'a la única' : `a las ${shown.length}`}</label>
      )}
      <ul className={`people ${selectable ? 'picking' : ''}`}>
        {shown.map((p) => {
          const [label, cls] = status(p);
          return (
            <li key={p.id}>
              {selectable && <input type="checkbox" aria-label={`Elegir a ${p.name}`} checked={picked.has(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />}
              <button onClick={() => { setMsg(null); setOpenId(p.id); }}>
                <span className="data"><b>{p.name}</b><span>{p.dni}{!p.dniOk && <em> revisar</em>}</span>{party.types.length > 1 && typeOf(p) && <span><i className="dot" style={{ background: typeOf(p)!.color }} />{typeOf(p)!.name}</span>}{due(p) > 0 ? <span className="due">Por cobrar {euros(due(p))}</span> : p.paid_at && <span>Pagada</span>}{from_(p) && <span>De {from_(p)}</span>}{p.reviewed_by && <span>{p.status === 'rejected' ? 'Rechazada' : 'Aprobada'} por {p.reviewed_by}</span>}{p.known && (p.known.name.toLowerCase() !== p.name.toLowerCase() || p.known.email !== p.email) && <em>En tu registro ese DNI es de {p.known.name}, {p.known.email}</em>}</span>
                <Status cls={cls} label={label} />
              </button>
            </li>
          );
        })}
      </ul>
      {people.length === 0 && <p className="empty">Todavía no hay nadie en la lista.</p>}
      {people.length > 0 && shown.length === 0 && <p className="empty">Nadie coincide con ese filtro.</p>}

      {chosen.length > 0 && !progress && (
        <div className="dock tools-dock">
          <span>{chosen.length} {chosen.length === 1 ? 'elegida' : 'elegidas'} <button className="link" onClick={() => setPicked(new Set())}><X />Desmarcar</button></span>
          {unapproved.length > 0 && can(me, 'approve') && <button disabled={busy} onClick={() => setSheet('review')}><UserCheck />Aprobar</button>}
          {unapproved.length > 0 && can(me, 'approve') && chosen.some((p) => p.status === 'pending') && <button disabled={busy} onClick={() => confirm(`¿Rechazar a ${nameList(chosen.filter((p) => p.status === 'pending').map((p) => p.name))}? No recibirán el QR. Podrás aprobarlas más tarde.`) && void bulk('PUT', { action: 'reject' }, (n) => `${howMany(n)} con la entrada rechazada.`)}><UserX />Rechazar</button>}
          {unapproved.length < chosen.length && can(me, 'send') && party.starts && !party.past && <button disabled={busy} onClick={() => setSheet('send')}><Send />Enviar QR</button>}
          {can(me, 'charge') && chosen.some(due) && <button disabled={busy} onClick={() => setSheet('pay')}><HandCoins />Cobrar</button>}
          {me.owner && chosen.every((p) => p.paid_at) && <button disabled={busy} onClick={() => confirm(`¿Quitar el pago de ${nameList(chosen.map((p) => p.name))}? Volverán a estar pendientes de pago.`) && void bulk('PUT', { action: 'unpay' }, (n) => `${howMany(n)} con el pago pendiente otra vez.`)}><Undo2 />Quitar pago</button>}
          {can(me, 'edit') && party.types.length > 1 && <button disabled={busy} onClick={() => setSheet('type')}><Tag />Tipo</button>}
          {can(me, 'edit') && !unapproved.length && (allOff
            ? <button disabled={busy} onClick={() => void bulk('PUT', { action: 'restore' }, (n) => `${howMany(n)} con la entrada activa otra vez.`)}><RotateCcw />Reactivar</button>
            : <button disabled={busy} onClick={() => confirm(`¿Anular ${chosen.length} ${chosen.length === 1 ? 'entrada' : 'entradas'}? ${nameList(chosen.map((p) => p.name))}.\nNo podrán pasar hasta que las reactives.`) && void bulk('PUT', { action: 'cancel' }, (n) => `${howMany(n)} con la entrada anulada.`)}><Ban />Anular</button>)}
          {me.owner && <button className="bad" disabled={busy} onClick={() => confirm(`¿Quitar a ${howMany(chosen.length)} de esta fiesta? ${nameList(chosen.map((p) => p.name))}.\nSus QR dejarán de valer. Seguirán en tu registro.`) && void bulk('DELETE', {}, (n) => `${howMany(n)} fuera de la fiesta. Siguen en tu registro.`)}><UserMinus />Eliminar</button>}
        </div>
      )}
      {sheet === 'send' && (
        <Sheet title={`Enviar QR a ${howMany(chosen.length)}`} onClose={() => setSheet(null)}>
          <SendChoice tickets={chosen.map((p) => ({ id: p.id, sent: !!p.sent_at, closed: p.status !== 'approved' || p.cancelled || !!p.used_at }))} onSend={(ids, onlyPending) => void sendPicked(ids, onlyPending)} />
        </Sheet>
      )}
      {sheet === 'review' && (
        <Sheet title={`Aprobar a ${howMany(unapproved.length)}`} onClose={() => setSheet(null)}>
          <p>{nameList(unapproved.map((p) => p.name))}.</p>
          {can(me, 'send') && party.starts && !party.past && <button className="main" onClick={() => void approve(true)}><Send />Aprobar y enviar el QR</button>}
          <button onClick={() => void approve(false)}><UserCheck />Solo aprobar</button>
        </Sheet>
      )}
      {sheet === 'pay' && (
        <Sheet title={`Cobrar a ${howMany(chosen.filter(due).length)}`} onClose={() => setSheet(null)}>
          <p>{nameList(chosen.filter(due).map((p) => p.name))}. En total, <b>{euros(chosen.reduce((n, p) => n + due(p), 0))}</b>.</p>
          <PayButtons busy={busy} onPay={(method) => void bulk('PUT', { action: 'pay', method }, (n) => `${howMany(n)} con la entrada pagada.`)} />
        </Sheet>
      )}
      {sheet === 'promoters' && <Promoters party={party} onClose={() => { setSheet(null); void load(); }} />}
      {sheet === 'type' && (
        <Sheet title={`Cambiar de tipo a ${howMany(chosen.length)}`} onClose={() => setSheet(null)}>
          <div className="list-pick">
            {party.types.map((x) => (
              <button key={x.id} onClick={() => void bulk('PUT', { action: 'type', typeId: x.id }, (n) => `${howMany(n)} con entrada ${x.name}.`)}>
                <i className="dot" style={{ background: x.color }} /><span><b>{x.name}</b>{kindText(x)}, {drinksText(x.drinks).toLowerCase()}</span>
              </button>
            ))}
          </div>
          <p className="hint">Sus QR siguen valiendo. Si ya recibieron el correo, ahí seguirá saliendo el tipo antiguo.</p>
        </Sheet>
      )}
      {sheet === 'add' && (
        <Sheet title="Añadir personas" onClose={() => setSheet(null)}>
          {me.owner && <div className="seg">
            <button aria-pressed={from === 'list'} onClick={() => setFrom('list')}><ClipboardList />Lista nueva</button>
            <button aria-pressed={from === 'registry'} onClick={() => setFrom('registry')}><Users />De tu registro</button>
          </div>}
          <TypeSelect types={party.types} value={newType || party.types[0]?.id} onChange={setNewType} label="Tipo de entrada" />
          {from === 'registry' && <PickPeople already={new Set(people.map((p) => p.dni))} busy={busy} onAdd={(personIds) => void add({ personIds })} />}
          {from === 'list' && <>
          <p>Pega las columnas desde Excel o sube un CSV: nombre, DNI y correo.{party.types.length > 1 && ' Si añades una cuarta columna con el tipo de entrada, se usa ese.'}</p>
          <textarea rows={7} aria-label="Lista de personas" value={list} onChange={(e) => setList(e.target.value)} placeholder={'Ana Pérez López;12345678Z;ana@correo.es'} />
          <div className="row">
            <button className="main" disabled={busy || !list.trim()} onClick={() => void add({ text: list })}><UserPlus />Añadir a la lista</button>
            <label className="file"><Upload />Subir CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setList(await readFile(f));
              e.target.value = '';
            }} /></label>
          </div>
          </>}
          {note}
          {problems.length > 0 && <ul className="problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </Sheet>
      )}

      {sheet === 'settings' && (
        <PartySettings party={party} onClose={() => setSheet(null)} onSaved={() => void run(async () => {}, 'Cambios guardados.')} onDeleted={() => { location.href = '/panel'; }} />
      )}

      {current && <PersonSheet key={current.id} p={current} eventId={id} me={me} types={party.types} dated={!!party.starts && !party.past} busy={busy || !!progress} run={run} note={note} onClose={() => setOpenId(null)} />}
    </main>
  );
}

/** Cómo ha pagado. Al elegirlo queda apuntado. */
function PayButtons({ busy, onPay }: { busy: boolean; onPay: (m: Method) => void }) {
  return <div className="pay" role="group" aria-label="Forma de pago">{METHODS.map(([m, label]) => <button key={m} disabled={busy} onClick={() => onPay(m)}>{label}</button>)}</div>;
}

/** Solo aparece si hay más de un tipo entre los que elegir. */
function TypeSelect({ types, value, onChange, label }: { types: TicketType[]; value?: number; onChange: (id: number) => void; label: string }) {
  if (types.length < 2) return null;
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {types.map((x) => <option key={x.id} value={x.id}>{x.name}: {kindText(x).toLowerCase()}, {drinksText(x.drinks).toLowerCase()}</option>)}
      </select>
    </label>
  );
}

function PersonSheet({ p, me, types, eventId, dated, busy, run, note, onClose }: {
  p: Person; me: Me; types: TicketType[]; eventId: number; dated: boolean; busy: boolean; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>; note: React.ReactNode; onClose: () => void;
}) {
  const [v, setV] = useState({ name: p.name, dni: p.dni, email: p.email, typeId: p.type_id ?? undefined });
  const mine = types.find((x) => x.id === p.type_id);
  const changed = v.name !== p.name || v.dni !== p.dni || v.email !== p.email || (v.typeId ?? null) !== p.type_id;
  const act = (action: string, ok: string) => run(() => api('/api/attendees', { id: p.id, action }, 'PATCH'), ok);
  return (
    <Sheet title={p.name} onClose={onClose}>
      <p>
        {p.status === 'pending' ? 'Se ha apuntado con un enlace y espera tu aprobación.' : p.status === 'rejected' ? 'Rechazada: no recibe el QR ni puede entrar.' : p.cancelled ? 'Entrada anulada.' : p.used_at ? `Entró el ${hour(p.used_at)}, ${p.used_door}.` : p.send_error ? `No se pudo enviar: ${p.send_error}` : p.sent_at ? `Entrada enviada el ${hour(p.sent_at)}.` : 'Entrada sin enviar.'}
        {!p.dniOk && ' La letra del DNI no cuadra; si es un pasaporte, es normal.'}
      </p>
      {p.reviewed_by && p.reviewed_at && <p>{p.status === 'rejected' ? 'Rechazada' : 'Aprobada'} por <b>{p.reviewed_by}</b> el {hour(p.reviewed_at)}.</p>}
      {mine && <p><i className="dot" style={{ background: mine.color }} /><b>{mine.name}</b>: {kindText(mine).toLowerCase()}, {drinksText(mine.drinks).toLowerCase()}.</p>}
      {p.payment ? (
        <p>Pagada: {euros(p.payment.cents)}, {methodName(p.payment.method).toLowerCase()}. Cobró {p.payment.by} el {hour(p.payment.at)}.{me.owner && <> <button className="link" disabled={busy} onClick={() => confirm(`¿Quitar el pago de ${p.name}? Volverá a estar pendiente.`) && run(() => api('/api/attendees', { eventId, ids: [p.id], action: 'unpay' }, 'PUT'), 'Pago quitado.')}>Quitar pago</button></>}</p>
      ) : p.status === 'approved' && !p.cancelled && !p.paid_at && priceOf(mine) > 0 && (
        <div className="owes"><p><b>Por cobrar {euros(priceOf(mine))}</b></p>
          {can(me, 'charge') && <PayButtons busy={busy} onPay={(method) => void run(() => api('/api/attendees', { eventId, ids: [p.id], action: 'pay', method }, 'PUT'), 'Pago apuntado.')} />}</div>
      )}
      {note}
      <div className="row">
        {p.status !== 'approved' && can(me, 'approve') && <button className="main" disabled={busy} onClick={() => run(() => api('/api/attendees', { eventId, ids: [p.id], action: 'approve' }, 'PUT'), 'Aprobada. Falta enviarle el QR.')}><UserCheck />Aprobar</button>}
        {p.status === 'pending' && can(me, 'approve') && <button disabled={busy} onClick={() => run(() => api('/api/attendees', { eventId, ids: [p.id], action: 'reject' }, 'PUT'), 'Rechazada.')}><UserX />Rechazar</button>}
        {p.status === 'approved' && !p.cancelled && dated && can(me, 'send') && (
          <button className="main" disabled={busy} onClick={() => (!p.sent_at || confirm(`Se enviará un QR nuevo a ${p.email} y el anterior dejará de valer. ¿Seguimos?`)) && run(() => api('/api/send', { eventId, id: p.id }), `Enviada a ${p.email}.`)}>
            <Send />{p.sent_at ? 'Reenviar con QR nuevo' : 'Enviar entrada'}
          </button>
        )}
        {p.used_at && me.owner && <button disabled={busy} onClick={() => confirm(`¿Dejar la entrada de ${p.name} sin usar? Podrá volver a entrar con su QR.`) && act('undo', 'Entrada sin usar otra vez.')}><Undo2 />Deshacer entrada</button>}
        {p.status === 'approved' && can(me, 'edit') && (p.cancelled ? <button disabled={busy} onClick={() => act('restore', 'Entrada activa.')}><RotateCcw />Reactivar</button> : <button disabled={busy} onClick={() => act('cancel', 'Entrada anulada.')}><Ban />Anular</button>)}
      </div>
      {can(me, 'edit') ? <form className="part" onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/attendees', { action: 'edit', id: p.id, ...v }, 'PATCH'), 'Cambios guardados.'); }}>
        <label>Nombre<input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required /></label>
        <label>DNI<input value={v.dni} onChange={(e) => setV({ ...v, dni: e.target.value })} required /></label>
        <label>Correo<input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required /></label>
        <TypeSelect types={types} value={v.typeId} onChange={(typeId) => setV({ ...v, typeId })} label="Tipo de entrada" />
        {(v.typeId ?? null) !== p.type_id && p.sent_at && v.email === p.email && <p className="hint">Su QR sigue valiendo y en la puerta saldrá el tipo nuevo, pero el correo que recibió dice el antiguo.</p>}
        {v.email !== p.email && <p className="hint">Al cambiar el correo, el QR anterior deja de valer y tendrás que enviar el nuevo.</p>}
        <button disabled={busy || !changed}><Check />Guardar cambios</button>
      </form> : <p>DNI {p.dni}{p.email && <><br />{p.email}</>}</p>}
      {me.owner && <div className="part danger">
        <button className="link bad" disabled={busy} onClick={async () => { if (confirm(`¿Quitar a ${p.name} de esta fiesta? Su QR dejará de valer. Seguirá en tu registro.`) && (await run(() => api('/api/attendees', { ids: [p.id] }, 'DELETE'), 'Persona quitada de la fiesta.'))) onClose(); }}><UserMinus />Quitar de esta fiesta</button>
      </div>}
    </Sheet>
  );
}
