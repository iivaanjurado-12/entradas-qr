'use client';
import { Check, ImagePlus, Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/client';
import type { Party } from '@/lib/events';
import TypesEditor, { fromTypes, toTypes } from './types-editor';

const COLORS = ['#ff5a36', '#ffb01f', '#d4f03c', '#2fd48a', '#27c3f3', '#5a6bff', '#c04bff', '#ff4f9a'];

/** Reduce el cartel a un JPEG ligero y saca de él el color más vivo. */
async function readPoster(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', 0.82);

    const s = document.createElement('canvas');
    s.width = s.height = 48;
    const y = s.getContext('2d')!;
    y.drawImage(c, 0, 0, 48, 48);
    const px = y.getImageData(0, 0, 48, 48).data;
    const bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      if (max < 90 || d < 50) continue;
      const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 3;
      const w = (d / max) * (max / 255) * d;
      const bin = bins[Math.floor(h) % 18];
      bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
    }
    const top = bins.reduce((a, b) => (b.w > a.w ? b : a));
    let color: string | null = null;
    if (top.w > 0) {
      const rgb = [top.r, top.g, top.b].map((v) => v / top.w);
      const up = Math.min(255 / Math.max(...rgb), 1.6); // que se vea bien sobre fondo oscuro
      color = `#${rgb.map((v) => Math.round(v * up).toString(16).padStart(2, '0')).join('')}`;
    }
    return { data, color };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function PartyForm({ party, onSaved }: { party?: Party; onSaved: (id: number) => void }) {
  const [v, setV] = useState({
    name: party?.name ?? '', date: party?.starts?.slice(0, 10) ?? '', from: party?.starts?.slice(11) ?? '23:00', to: party?.ends?.slice(11) ?? '06:00',
    place: party?.place ?? '', message: party?.message ?? '', color: party?.color ?? COLORS[0],
  });
  const [signup, setSignup] = useState(party?.signup ?? false);
  const [types, setTypes] = useState(() => fromTypes(party?.types));
  const [poster, setPoster] = useState<string | null | undefined>(undefined);
  const [fromPoster, setFromPoster] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const shown = poster ?? (poster === undefined && party?.has_poster ? `/api/poster?id=${party.id}&v=${party.poster_v}` : null);
  const colors = [...new Set([fromPoster, v.color, ...COLORS].filter(Boolean) as string[])];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ id: number }>('/api/events', { ...v, id: party?.id, poster, types: toTypes(types), signup });
      onSaved(r.id);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save}>
      <div className="poster-pick">
        <label className="drop" style={{ borderColor: v.color }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown ? <img src={shown} alt="Cartel elegido" /> : <span><ImagePlus />Subir cartel</span>}
          <input type="file" accept="image/*" onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const r = await readPoster(f);
              setPoster(r.data);
              setFromPoster(r.color);
              if (r.color) setV((o) => ({ ...o, color: r.color! }));
              setError('');
            } catch {
              setError('No se ha podido leer esa imagen. Prueba con un JPG o PNG.');
            }
          }} />
        </label>
        <div>
          <fieldset className="colors">
            <legend>Color de la fiesta</legend>
            {colors.map((c) => (
              <label key={c} style={{ background: c }} title={c === fromPoster ? 'Color del cartel' : c}>
                <input type="radio" name="color" aria-label={c === fromPoster ? 'Color del cartel' : `Color ${c}`} checked={v.color === c} onChange={() => setV({ ...v, color: c })} />
              </label>
            ))}
          </fieldset>
          {shown && <button type="button" className="link" onClick={() => { setPoster(null); setFromPoster(null); }}>Quitar cartel</button>}
        </div>
      </div>
      <label>Nombre<input value={v.name} onChange={set('name')} required maxLength={120} /></label>
      <label>Fecha<input type="date" value={v.date} onChange={set('date')} required /></label>
      <div className="two">
        <label>Empieza<input type="time" value={v.from} onChange={set('from')} required /></label>
        <label>Termina<input type="time" value={v.to} onChange={set('to')} required /></label>
      </div>
      <p className="hint">La puerta acepta sus QR desde 6 horas antes de empezar hasta la hora de fin.{v.to <= v.from && ' Termina al día siguiente.'}</p>
      <TypesEditor types={types} onChange={setTypes} />
      <label className="check"><input type="checkbox" checked={signup} onChange={(e) => setSignup(e.target.checked)} /><span>La gente puede apuntarse con un enlace<small>Le das un enlace a cada RRPP y tú apruebas a quien se apunte.</small></span></label>
      <label>Lugar<input value={v.place} onChange={set('place')} maxLength={160} /></label>
      <label>Mensaje para la entrada (opcional)<textarea rows={3} value={v.message} onChange={set('message')} maxLength={1500} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}>{party ? <Check /> : <Plus />}{busy ? 'Guardando…' : party ? 'Guardar cambios' : 'Crear fiesta'}</button>
    </form>
  );
}
