'use client';
import { Check, Copy, Pencil, Plus, RotateCcw, Share2, UserMinus, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { Promoter } from '@/app/api/promoters/route';
import Sheet from '@/components/sheet';
import { api } from '@/lib/client';
import type { Party } from '@/lib/events';

type Data = { signup: boolean; promoters: Promoter[]; others: { id: number; name: string; n: number }[] };

/** Los RRPP de una fiesta: cada uno con su enlace para que la gente se apunte. */
export default function Promoters({ party, onClose }: { party: Party; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Promoter | 'new' | null>(null);
  const [copied, setCopied] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Data>(`/api/promoters?event=${party.id}`, undefined, 'GET').then(setData), [party.id]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function run(body: object, method = 'POST') {
    setBusy(true);
    setError('');
    try {
      await api('/api/promoters', { eventId: party.id, ...body }, method);
      await load();
      setEdit(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  const url = (p: Promoter) => `${location.origin}/apuntarse/${p.token}`;
  const share = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <Sheet title="RRPP" onClose={onClose}>
      {error && <p className="error" role="alert">{error}</p>}
      {!data ? !error && <p>Cargando…</p> : (
        <>
          <form>
            <label className="check"><input type="checkbox" disabled={busy} checked={data.signup} onChange={(e) => void run({ signup: e.target.checked })} />
              <span>La gente puede apuntarse con un enlace<small>{data.signup ? 'Quien se apunte espera tu aprobación.' : 'Ahora mismo no funciona ningún enlace de esta fiesta.'}</small></span></label>
          </form>
          {data.signup && !party.starts && <p className="error">Pon la fecha de la fiesta para que los enlaces funcionen.</p>}
          {edit ? (
            <Editor key={edit === 'new' ? 0 : edit.id} p={edit === 'new' ? null : edit} party={party} busy={busy} onCancel={() => setEdit(null)} onSave={(v) => void run(v)} />
          ) : (
            <button className={data.promoters.length ? '' : 'main'} onClick={() => setEdit('new')}><Plus />Añadir RRPP</button>
          )}
          {!edit && data.promoters.length === 0 && data.others.length > 0 && (
            <label>O trae los de otra fiesta
              <select value={0} disabled={busy} onChange={(e) => void run({ copyFrom: Number(e.target.value) })}>
                <option value={0}>Elige la fiesta</option>
                {data.others.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.n})</option>)}
              </select>
            </label>
          )}
          {data.promoters.map((p) => (
            <article key={p.id} className={`promo ${p.active ? '' : 'gone'}`}>
              <h3>{p.name}{!p.active && ' (quitado)'}</h3>
              <p className="ico"><Users /><span>{p.signed}{p.quota ? ` de ${p.quota}` : ''} apuntadas, {p.waiting} por aprobar, {p.approved} aprobadas, {p.inside} dentro</span></p>
              <div className="row">
                {p.active ? (
                  <>
                    {share && <button disabled={!data.signup} onClick={() => navigator.share({ title: party.name, text: `Apúntate a ${party.name}`, url: url(p) }).catch(() => {})}><Share2 />Compartir</button>}
                    <button disabled={!data.signup} onClick={() => navigator.clipboard.writeText(url(p)).then(() => setCopied(p.id), () => setError(`No se ha podido copiar. El enlace es ${url(p)}`))}>{copied === p.id ? <Check /> : <Copy />}{copied === p.id ? 'Copiado' : 'Copiar enlace'}</button>
                    <button onClick={() => setEdit(p)}><Pencil />Editar</button>
                    <button className="bad" disabled={busy} onClick={() => confirm(`¿Quitar a ${p.name}? Su enlace dejará de funcionar.${p.signed ? ' La gente que ha traído se queda.' : ''}`) && void run({ id: p.id }, 'DELETE')}><UserMinus />Quitar</button>
                  </>
                ) : <button disabled={busy} onClick={() => void run({ id: p.id, active: true })}><RotateCcw />Volver a activar</button>}
              </div>
            </article>
          ))}
        </>
      )}
    </Sheet>
  );
}

function Editor({ p, party, busy, onCancel, onSave }: { p: Promoter | null; party: Party; busy: boolean; onCancel: () => void; onSave: (v: object) => void }) {
  const [name, setName] = useState(p?.name ?? '');
  const [quota, setQuota] = useState(p?.quota ? String(p.quota) : '');
  const [typeId, setTypeId] = useState(p?.type_id ?? party.types[0]?.id);
  return (
    <form className="promo" onSubmit={(e) => { e.preventDefault(); onSave({ id: p?.id, name, quota: quota ? Number(quota) : null, typeId }); }}>
      <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoFocus /></label>
      {party.types.length > 1 && (
        <label>Tipo de entrada para su gente
          <select value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>{party.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </label>
      )}
      <label>Máximo de personas (opcional)<input inputMode="numeric" value={quota} onChange={(e) => setQuota(e.target.value.replace(/\D/g, ''))} placeholder="Sin límite" /></label>
      <div className="row"><button className="main" disabled={busy}><Check />Guardar</button><button type="button" onClick={onCancel}>Cancelar</button></div>
    </form>
  );
}
