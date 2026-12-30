'use client';
import { Banknote, CupSoda, Gift, Minus, Plus, Trash2 } from 'lucide-react';
import { drinksText, TYPE_COLORS, type TicketType } from '@/lib/types';

/** price se guarda como lo escribe la persona ("12,50") y se convierte al guardar. */
export type Draft = { key: string; id: number | null; name: string; color: string; drinks: number; kind: 'invite' | 'paid'; price: string; people: number };

let n = 0;
const blank = (i: number, name = ''): Draft => ({ key: `n${++n}`, id: null, name, color: TYPE_COLORS[i % TYPE_COLORS.length], drinks: 0, kind: 'invite', price: '', people: 0 });

export const fromTypes = (types?: TicketType[]): Draft[] =>
  types?.length
    ? types.map((t) => ({ key: `t${t.id}`, id: t.id, name: t.name, color: t.color, drinks: t.drinks, kind: t.kind, price: t.price ? String(t.price / 100).replace('.', ',') : '', people: t.total }))
    : [blank(0, 'General')];

export const toTypes = (drafts: Draft[]) =>
  drafts.map(({ id, name, color, drinks, kind, price }) => {
    const v = price.trim().replace(',', '.');
    if (kind === 'paid' && v && !/^\d{1,5}(\.\d{1,2})?$/.test(v)) throw new Error(`Revisa el precio de ${name || 'la entrada'}`);
    return { id, name, color, drinks, kind, price: kind === 'paid' && v ? Math.round(Number(v) * 100) : null };
  });

export default function TypesEditor({ types, onChange }: { types: Draft[]; onChange: (t: Draft[]) => void }) {
  const set = (key: string, change: Partial<Draft>) => onChange(types.map((t) => (t.key === key ? { ...t, ...change } : t)));
  return (
    <fieldset className="kinds">
      <legend>Tipos de entrada</legend>
      {types.map((t) => {
        const label = t.name || 'este tipo';
        return (
          <div className="kind" key={t.key}>
            <div className="head">
              <label>Color<input type="color" value={t.color} onChange={(e) => set(t.key, { color: e.target.value })} aria-label={`Color de ${label}`} /></label>
              <label>Nombre<input value={t.name} onChange={(e) => set(t.key, { name: e.target.value })} required maxLength={40} placeholder="VIP" /></label>
            </div>
            <div className="seg" role="group" aria-label={`Modalidad de ${label}`}>
              <button type="button" aria-pressed={t.kind === 'invite'} onClick={() => set(t.key, { kind: 'invite' })}><Gift />Invitación</button>
              <button type="button" aria-pressed={t.kind === 'paid'} onClick={() => set(t.key, { kind: 'paid' })}><Banknote />De pago</button>
            </div>
            {t.kind === 'paid' && <label>Precio en euros (opcional)<input inputMode="decimal" value={t.price} onChange={(e) => set(t.key, { price: e.target.value })} placeholder="10" /></label>}
            {t.kind === 'paid' && <p className="hint">{t.price.trim() ? 'Nadie entra sin pagar: la puerta avisa si está pendiente.' : 'Sin precio, la puerta no avisa de los pagos pendientes.'}</p>}
            <label className="check"><input type="checkbox" checked={t.drinks > 0} onChange={(e) => set(t.key, { drinks: e.target.checked ? 1 : 0 })} /><CupSoda />Con consumición</label>
            {t.drinks > 0 && (
              <div className="step">
                <button type="button" aria-label="Una menos" disabled={t.drinks < 2} onClick={() => set(t.key, { drinks: t.drinks - 1 })}><Minus /></button>
                <b role="status">{drinksText(t.drinks)}</b>
                <button type="button" aria-label="Una más" disabled={t.drinks > 19} onClick={() => set(t.key, { drinks: t.drinks + 1 })}><Plus /></button>
              </div>
            )}
            {types.length > 1 && (t.people > 0
              ? <p className="hint">Tiene {t.people} {t.people === 1 ? 'persona' : 'personas'}. Para quitarlo, cámbialas antes de tipo.</p>
              : <button type="button" className="link bad" onClick={() => onChange(types.filter((x) => x.key !== t.key))}><Trash2 />Quitar {label}</button>)}
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...types, blank(types.length)])}><Plus />Añadir tipo de entrada</button>
    </fieldset>
  );
}
