'use client';
import { ArrowLeft, Check, Copy, Eye, HandCoins, IdCard, Lock, LockOpen, Megaphone, Pencil, Plus, RefreshCw, ScanQrCode, Search, Send, Share2, Trash2, UserCheck, Users, WifiOff, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import Sheet from '@/components/sheet';
import type { AccessRow } from '@/app/api/accesses/route';
import { api, hour } from '@/lib/client';
import { longDate } from '@/lib/dates';
import { complete, PERMS, type Perm } from '@/lib/perms';

type P = { id: number; name: string; starts: string | null; past: boolean };
const ICON: Record<Perm, LucideIcon> = { scan: ScanQrCode, search: Search, dni: IdCard, charge: HandCoins, offline: WifiOff, counts: Users, view: Eye, edit: Pencil, send: Send, approve: UserCheck, promote: Megaphone };
const DEFAULT: Perm[] = ['scan', 'dni'];
const label = (p: Perm) => PERMS.find((x) => x[0] === p)![1];

export default function Accesses() {
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [parties, setParties] = useState<P[]>([]);
  const [open, setOpen] = useState<AccessRow | 'new' | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api<{ accesses: AccessRow[]; parties: P[] }>('/api/accesses', undefined, 'GET').then((r) => { setRows(r.accesses); setParties(r.parties); }, (e) => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);

  const where = (a: AccessRow) => a.perms.every((p) => p === 'promote') ? 'RRPP, en las fiestas que le asignes' : a.events === null ? 'Todas las fiestas' : parties.filter((p) => a.events!.includes(p.id)).map((p) => p.name).join(', ') || 'Ninguna fiesta: las suyas se han borrado';
  const showKey = (name: string, key: string) => setLink({ name, url: `${location.origin}/entrar#${key}` });

  return (
    <main className="wide">
      <header className="bar"><a href="/panel"><ArrowLeft />Tus fiestas</a></header>
      <h1 className="display top">Accesos</h1>
      <p className="hint">Crea un enlace para cada persona y decide qué puede ver y hacer. Los cambios se aplican al momento.</p>
      <div className="acts"><button className="main" onClick={() => setOpen('new')}><Plus />Crear acceso</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="people">
        {rows?.map((a) => (
          <li key={a.id}>
            <button onClick={() => setOpen(a)}>
              <span className="data"><b>{a.name}</b><span>{where(a)}</span><span className="can">{a.perms.map((p) => { const I = ICON[p]; return <I key={p} aria-label={label(p)} role="img" />; })}</span></span>
              <span className={`st ${a.active ? 'in' : 'err'}`}>{a.active ? 'Activo' : 'Bloqueado'}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows?.length === 0 && <p className="empty">Todavía no has dado acceso a nadie. Solo entras tú, con tu contraseña.</p>}

      {open && !link && (
        <Editor key={open === 'new' ? 0 : open.id} a={open === 'new' ? null : open} parties={parties} onClose={() => setOpen(null)}
          onKey={showKey} onDone={() => { setOpen(null); void load(); }} />
      )}
      {link && <LinkSheet {...link} onClose={() => { setLink(null); setOpen(null); void load(); }} />}
    </main>
  );
}

export function LinkSheet({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const share = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <Sheet title={`Enlace de ${name}`} onClose={onClose}>
      <p>Pásaselo solo a esa persona: quien lo tenga entra con sus permisos. <b>Cópialo ahora, no se podrá volver a ver.</b></p>
      <code className="link-box">{url}</code>
      <div className="row">
        {share && <button className="main" onClick={() => navigator.share({ text: `Tu acceso a las fiestas, ${name}: ${url}` }).catch(() => {})}><Share2 />Compartir</button>}
        <button className={share ? '' : 'main'} onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}>{copied ? <Check /> : <Copy />}{copied ? 'Copiado' : 'Copiar enlace'}</button>
      </div>
    </Sheet>
  );
}

function Editor({ a, parties, onClose, onKey, onDone }: { a: AccessRow | null; parties: P[]; onClose: () => void; onKey: (name: string, key: string) => void; onDone: () => void }) {
  const [name, setName] = useState(a?.name ?? '');
  const [perms, setPerms] = useState<Perm[]>(a?.perms ?? DEFAULT);
  const [events, setEvents] = useState<number[] | null>(a ? a.events : null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const listed = parties.filter((p) => !p.past || events?.includes(p.id));

  async function run(fn: () => Promise<{ key?: string | null }>) {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      if (r.key) onKey(name.trim(), r.key);
      else onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const post = (body: object) => run(() => api('/api/accesses', body));
  const flip = (p: Perm) => setPerms(perms.includes(p) ? perms.filter((x) => x !== p && complete([x]).every((y) => y !== p)) : complete([...perms, p]));

  return (
    <Sheet title={a ? a.name : 'Nuevo acceso'} onClose={onClose}>
      {a && <p className="hint">{a.last_seen ? `Última vez: ${hour(a.last_seen)}.` : 'Todavía no ha entrado.'} En la puerta ha dado paso a {a.valid} y ha parado a {a.denied}.{(a.approved > 0 || a.rejected > 0) && ` De quienes se han apuntado, ha aprobado a ${a.approved} y rechazado a ${a.rejected}.`}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void post({ id: a?.id, name, perms, events }); }}>
        <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Pepe, puerta principal" required maxLength={40} /></label>
        <fieldset className="perms">
          <legend>Qué puede hacer</legend>
          {PERMS.map(([p, title, sub]) => {
            const I = ICON[p];
            return <label key={p}><input type="checkbox" checked={perms.includes(p)} onChange={() => flip(p)} /><span>{title}<small>{sub}</small></span><I /></label>;
          })}
        </fieldset>
        {perms.some((p) => p !== 'promote') && <fieldset className="perms">
          <legend>En qué fiestas</legend>
          <label><input type="checkbox" checked={events === null} onChange={(e) => setEvents(e.target.checked ? null : [])} /><span>Todas<small>También las que crees más adelante</small></span></label>
          {events !== null && listed.map((p) => (
            <label key={p.id}><input type="checkbox" checked={events.includes(p.id)} onChange={(e) => setEvents(e.target.checked ? [...events, p.id] : events.filter((x) => x !== p.id))} /><span>{p.name}<small>{p.starts ? longDate(p.starts) : 'Sin fecha'}</small></span></label>
          ))}
        </fieldset>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main" disabled={busy}>{a ? <Check /> : <Plus />}{a ? 'Guardar cambios' : 'Crear y ver enlace'}</button>
      </form>
      {a && (
        <div className="part danger">
          <button className="link" disabled={busy} onClick={() => confirm(`Se creará un enlace nuevo para ${a.name} y el anterior dejará de valer. ¿Seguimos?`) && post({ id: a.id, renew: true })}><RefreshCw />Crear enlace nuevo</button>
          <button className="link" disabled={busy} onClick={() => post({ id: a.id, active: !a.active })}>{a.active ? <Lock /> : <LockOpen />}{a.active ? 'Bloquear acceso' : 'Desbloquear acceso'}</button>
          <button className="link bad" disabled={busy} onClick={() => confirm(`¿Borrar el acceso de ${a.name}?`) && run(() => api('/api/accesses', { id: a.id }, 'DELETE'))}><Trash2 />Borrar acceso</button>
        </div>
      )}
    </Sheet>
  );
}
