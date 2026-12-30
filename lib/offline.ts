import { api, ApiError } from './client';
import type { Method, TypeInfo } from './types';

/** Persona en la lista guardada. h: huella de su QR. s: 0 aprobada, 1 anulada, 2 sin aprobar. u, w: cuándo y por dónde entró. p: pagada. */
export type SavedPerson = { i: number; e: number; h: string; n: string; d: string; t: number | null; s: 0 | 1 | 2; u: string | null; w: string | null; p: 0 | 1 };
export type SavedParty = {
  id: number; name: string; color: string; has_poster: boolean; poster_v: number; starts: string; ends: string;
  opens: number; closes: number; types: (TypeInfo & { id: number })[];
};
/** Lo que hay que contarle al servidor cuando vuelva la conexión: una entrada, o su devolución. */
export type Item = { key: string; id: number; eventId: number; name: string; scanId: string; at: number; h?: string; pay?: { method: Method; cents: number }; reject?: boolean };
/** Lo que este móvil ha hecho después de pedir la lista: manda sobre lo que diga la lista. */
type Mark = { u: string | null; w: string | null; p: 0 | 1; t: number };
type Saved = { who: string; v: string; at: number; skew: number; parties: SavedParty[]; people: SavedPerson[] };
export type Problem = { kind: string; name: string; door?: string | null; at?: string | null };

let db: IDBDatabase | null = null;
let who = '';
let door = '';
let saved: Saved | null = null;
let marks = new Map<number, Mark>();
let queue: Item[] = [];
let byHash = new Map<string, SavedPerson>();
let byId = new Map<number, SavedPerson>();
let sending = false;

const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = (name: 'kv' | 'queue', mode: IDBTransactionMode = 'readwrite') => db!.transaction(name, mode).objectStore(name);
const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('puerta', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('queue', { keyPath: 'key' }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

export async function hash(token: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token.trim().toUpperCase().slice(0, 200))));
  return btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Hora del servidor, aunque el reloj del móvil vaya mal. */
export const now = () => Date.now() + (saved?.skew ?? 0);
const same = (p: SavedPerson): SavedPerson => ({ ...p, ...(({ u, w, p: paid }) => ({ u, w, p: paid }))(marks.get(p.i) ?? p) });

function index() {
  byHash = new Map(saved?.people.map((p) => [p.h, p]));
  byId = new Map(saved?.people.map((p) => [p.i, p]));
}
const usable = () => !!saved?.parties.some((p) => p.closes > now());

/** Carga lo que hubiera guardado. Devuelve false si este navegador no puede guardar nada. */
export async function start(me: string, name: string) {
  who = me;
  door = name;
  try {
    db ??= await open();
    const [s, m, items] = await Promise.all([
      wait<Saved | undefined>(store('kv', 'readonly').get('saved')), wait<[number, Mark][] | undefined>(store('kv', 'readonly').get('marks')), wait<Item[]>(store('queue', 'readonly').getAll()),
    ]);
    queue = items.sort((a, b) => a.key.localeCompare(b.key));
    // La lista de otra persona, o la de una fiesta que ya acabó, no se usa y se borra.
    if (s && s.who === who && s.parties.some((p) => p.closes > Date.now() + s.skew)) {
      saved = s;
      marks = new Map(m);
    } else if (s) await wipe();
    index();
    return !!crypto.subtle;
  } catch {
    db = null;
    return false;
  }
}
async function wipe() {
  saved = null;
  marks = new Map();
  index();
  if (db) await wait(store('kv').clear()).catch(() => {});
}

export const ready = () => !!db && usable();
export const savedAt = () => saved?.at ?? null;
export const unsent = () => queue.length;
/** Este móvil ya lo ha dejado pasar y el servidor todavía no lo sabe. */
export const isQueued = (id: number) => queue.some((x) => x.id === id);

/** Pide la lista del día. Solo se descarga entera si ha cambiado algo. */
export async function refresh() {
  if (!db) return;
  const asked = Date.now();
  try {
    const r = await api<{ v: string; now: number; parties?: SavedParty[]; people?: SavedPerson[] }>(`/api/offline?v=${saved?.v ?? ''}`, undefined, 'GET', 20_000);
    const next = { who, v: r.v, at: r.now, skew: r.now - Date.now() };
    if (r.parties && r.people) {
      if (!r.parties.length) return wipe();
      saved = { ...next, parties: r.parties, people: r.people };
      index();
    } else if (saved) saved = { ...saved, ...next };
    // Lo que se hizo antes de pedirla ya viene en la lista, salvo lo que sigue sin enviar.
    for (const [id, m] of marks) if (m.t < asked && !isQueued(id)) marks.delete(id);
    await wait(store('kv').put(saved, 'saved'));
    await wait(store('kv').put([...marks], 'marks'));
  } catch (e) {
    // Le han quitado el permiso: fuera la lista.
    if (e instanceof ApiError && e.status === 403) await forget();
    throw e;
  }
}

async function mark(id: number, change: Partial<Omit<Mark, 't'>>) {
  if (!db) return;
  const p = byId.get(id);
  const old = marks.get(id) ?? { u: p?.u ?? null, w: p?.w ?? null, p: p?.p ?? 0 };
  marks.set(id, { ...old, ...change, t: Date.now() });
  await wait(store('kv').put([...marks], 'marks')).catch(() => {});
}
/** El servidor ha contestado: se apunta aquí para que, si se corta justo después, ese QR no vuelva a pasar. */
export const learn = (id: number, usedAt: string | null, usedDoor: string | null, paid?: boolean) =>
  mark(id, { u: usedAt, w: usedDoor, ...(paid === undefined ? {} : { p: paid ? 1 : 0 }) });

let last = 0;
async function push(x: Omit<Item, 'key'>) {
  // Clave que ordena por llegada, para enviarlas en el mismo orden.
  last = Math.max(last + 1, Date.now());
  const item: Item = { ...x, key: `${String(last).padStart(15, '0')}-${x.scanId.slice(0, 8)}` };
  await wait(store('queue').add(item));
  queue.push(item);
}

export async function find(key: { token: string } | { id: number }) {
  if (!ready()) return undefined;
  const p = 'id' in key ? byId.get(key.id) : byHash.get(await hash(key.token));
  return p && same(p);
}

const info = (p: SavedPerson) => {
  const party = saved!.parties.find((x) => x.id === p.e)!;
  const { id: _id, ...type } = party.types.find((x) => x.id === p.t) ?? { id: 0, name: '' };
  void _id;
  return {
    person: { id: p.i, name: p.n, dni: p.d, usedAt: p.u, usedDoor: p.w },
    party: { name: party.name, starts: party.starts, ends: party.ends, color: party.color, past: party.closes < now() },
    type: type.name ? (type as TypeInfo) : null, eventId: party.id, open: party.opens <= now() && party.closes > now(),
  };
};

/** Lo mismo que hace el servidor al escanear, con la lista guardada. Si da paso, queda en la cola para enviarlo. */
export async function check(key: { token: string } | { id: number }, scanId: string, only: number | null, pay?: Method) {
  const p = await find(key);
  // Un QR de esta app son 26 letras y números. Si no, no hace falta lista para saber que no vale.
  if (!p) return { result: 'token' in key && !/^[A-Z0-9]{26}$/.test(key.token.trim().toUpperCase()) ? ('unknown' as const) : ('unlisted' as const), person: null, party: null, type: null };
  const { eventId, open: isOpen, ...x } = info(p);
  const price = x.type?.kind === 'paid' ? x.type.price ?? 0 : 0;
  const due = price > 0 && !p.p;
  const result = !isOpen ? 'date' : only !== null && only !== eventId ? 'other' : p.s === 2 ? 'pending' : p.s === 1 ? 'cancelled' : p.u ? 'used' : due && !pay ? 'unpaid' : 'valid';
  if (result === 'valid') {
    const at = now();
    const u = new Date(at).toISOString();
    // Primero se guarda y después se da paso: si el móvil se apaga, no se pierde.
    await push({ id: p.i, eventId, name: p.n, scanId, at, h: 'token' in key ? p.h : undefined, pay: due && pay ? { method: pay, cents: price } : undefined });
    await mark(p.i, { u, w: door, ...(due ? { p: 1 } : {}) });
    x.person.usedAt = u;
    x.person.usedDoor = door;
  }
  return { result: result as 'valid' | 'used' | 'cancelled' | 'other' | 'date' | 'pending' | 'unpaid', ...x };
}

/** El DNI no coincide y no hay conexión: la entrada vuelve a valer aquí ya, y en el servidor cuando se pueda. */
export async function giveBack(id: number, eventId: number | null, name: string, scanId: string, paidNow: boolean) {
  // Si su entrada aún no ha salido del móvil, no llega a salir. La devolución se manda igual: el servidor pudo apuntarla antes del corte.
  const mine = queue.find((x) => x.scanId === scanId && !x.reject);
  if (mine && !sending) {
    queue = queue.filter((x) => x !== mine);
    await wait(store('queue').delete(mine.key));
  }
  await push({ id, eventId: eventId ?? byId.get(id)?.e ?? 0, name, scanId, at: now(), reject: true });
  await mark(id, { u: null, w: null, ...(paidNow ? { p: 0 } : {}) });
}

/** Envía lo pendiente en orden. Devuelve lo que no cuadró. Si no hay conexión, se queda para la próxima. */
export async function sync(): Promise<Problem[]> {
  if (!db || sending || !queue.length) return [];
  sending = true;
  const problems: Problem[] = [];
  try {
    while (queue.length) {
      const batch = queue.slice(0, 100);
      const r = await api<{ done: string[]; problems: Problem[] }>('/api/offline', { items: batch }, 'POST', 30_000);
      const done = new Set(r.done);
      for (const k of done) await wait(store('queue').delete(k));
      queue = queue.filter((x) => !done.has(x.key));
      problems.push(...r.problems);
      if (done.size < batch.length) break;
    }
  } catch {
    // Seguimos sin conexión.
  } finally {
    sending = false;
  }
  return problems;
}

export type Found = { id: number; name: string; dni: string; usedAt: string | null; cancelled: boolean; party: string; open: boolean; starts: string | null; type: string | null; typeColor: string | null; due: number | null };
const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function search(text: string): Found[] {
  const t = flat(text.trim());
  const dni = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (saved?.people ?? []).filter((p) => p.s !== 2 && (flat(p.n).includes(t) || (dni.length > 2 && p.d.includes(dni)))).slice(0, 20).map(same).map((p) => {
    const { person, party, type, open: isOpen } = info(p);
    return { ...person, cancelled: p.s === 1, party: party.name, open: isOpen, starts: party.starts, type: type?.name ?? null, typeColor: type?.color ?? null, due: type?.kind === 'paid' && type.price && !p.p ? type.price : null };
  });
}

/** Lo que enseña la puerta arriba, sacado de la lista guardada. */
export function doors(counts: boolean) {
  const t = now();
  const next = saved?.parties.find((p) => p.opens > t);
  return {
    open: (saved?.parties ?? []).filter((p) => p.opens <= t && p.closes > t).map((p) => {
      const list = saved!.people.filter((x) => x.e === p.id).map(same);
      return { id: p.id, name: p.name, color: p.color, has_poster: p.has_poster, poster_v: p.poster_v, starts: p.starts, ends: p.ends, inside: counts ? list.filter((x) => x.u).length : null, total: counts ? list.filter((x) => !x.s).length : null };
    }),
    next: next ? { name: next.name, starts: next.starts } : null,
  };
}

/** Hace que la pantalla del escáner se pueda abrir sin internet. */
export async function keepPage() {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin) && (u.includes('/_next/static/') || u.includes('/api/poster')));
  reg.active?.postMessage({ type: 'keep', urls: [...new Set(urls)] });
}

/** Borra del móvil la lista y la pantalla guardadas. Lo que falte por enviar no se toca. */
export async function forget() {
  try {
    db ??= await open();
    await wipe();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
}

/** Cierra la sesión. Si hay entradas sin enviar, no deja salir: se perderían. */
export async function logout(to: string) {
  try {
    db ??= await open();
    queue = (await wait<Item[]>(store('queue', 'readonly').getAll())).sort((a, b) => a.key.localeCompare(b.key));
  } catch {}
  await sync();
  if (queue.length) return alert(`Este móvil tiene ${queue.length === 1 ? 'una entrada' : `${queue.length} entradas`} sin enviar. Espera a tener conexión para salir.`);
  try {
    await api('/api/logout', {}, 'POST', 15_000);
  } catch {
    return alert('Para salir hace falta conexión. Prueba otra vez cuando vuelva.');
  }
  await forget();
  location.href = to;
}
