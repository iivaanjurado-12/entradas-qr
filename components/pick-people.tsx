'use client';
import { UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { Known } from '@/lib/registry';

/** Elegir personas del registro para añadirlas a una fiesta. */
export default function PickPeople({ already, busy, onAdd }: { already: Set<string>; busy: boolean; onAdd: (ids: number[]) => void }) {
  const [people, setPeople] = useState<Known[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  useEffect(() => {
    api<{ people: Known[] }>('/api/people', undefined, 'GET').then((r) => setPeople(r.people), (e) => setError(e.message));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!people) return <p>Cargando…</p>;
  const free = people.filter((p) => !already.has(p.dni));
  if (!free.length) return <p>{people.length ? 'Todo tu registro ya está en esta fiesta.' : 'Tu registro está vacío. Se llena solo al añadir gente a tus fiestas.'}</p>;
  const s = search.trim().toLowerCase();
  const shown = free.filter((p) => !s || `${p.name} ${p.dni} ${p.email}`.toLowerCase().includes(s));
  const all = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const toggle = (ids: number[], on: boolean) => {
    const n = new Set(picked);
    ids.forEach((i) => (on ? n.add(i) : n.delete(i)));
    setPicked(n);
  };
  return (
    <>
      <input type="search" aria-label="Buscar en el registro" placeholder="Buscar nombre, DNI o correo" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="checks">
        <label><input type="checkbox" checked={all} onChange={() => toggle(shown.map((p) => p.id), !all)} /><b>{s ? `Los ${shown.length} encontrados` : `Todos (${free.length})`}</b></label>
        {shown.map((p) => (
          <label key={p.id}>
            <input type="checkbox" checked={picked.has(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />
            <span><b>{p.name}</b><small>{p.dni}</small></span>
          </label>
        ))}
      </div>
      <button className="main" disabled={busy || !picked.size} onClick={() => onAdd([...picked])}>
        <UserPlus />{picked.size ? `Añadir ${picked.size} ${picked.size === 1 ? 'persona' : 'personas'}` : 'Elige a quién añadir'}
      </button>
    </>
  );
}
