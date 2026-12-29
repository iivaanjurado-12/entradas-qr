import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { q } from './db';
import type { Me, Perm } from './perms';

/** admin: el superusuario, con ADMIN_PASSWORD. user: un acceso creado por él desde el panel. */
type Cookie = { role: 'admin' | 'user'; id?: number; v?: number; exp: number };
/** events: fiestas que puede ver, o null si son todas. */
export type Access = Me & { id: number | null; events: number[] | null };

const COOKIE = 'sesion';
const DAYS = { admin: 3, user: 7 };

function env(name: string, min: number) {
  const v = process.env[name] ?? '';
  if (v.length < min) throw new Error(`Falta la variable ${name} (mínimo ${min} caracteres)`);
  return v;
}
const secret = () => env('SESSION_SECRET', 32);
// La clave de firma del superusuario incluye su contraseña: si la cambia, se cierran sus sesiones.
const sign = (body: string, role: Cookie['role']) =>
  createHmac('sha256', `${secret()}|${role === 'admin' ? env('ADMIN_PASSWORD', 8) : 'user'}`).update(body).digest('base64url');
function same(a: string, b: string) {
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

export const checkOwner = (password: string) => same(password, env('ADMIN_PASSWORD', 8));
/** Las claves de acceso no se guardan: solo su huella. */
export const hashKey = (key: string) => createHmac('sha256', `${secret()}|key`).update(key.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

async function save(c: Omit<Cookie, 'exp'>) {
  const body = Buffer.from(JSON.stringify({ ...c, exp: Date.now() + DAYS[c.role] * 864e5 })).toString('base64url');
  (await cookies()).set(COOKIE, `${body}.${sign(body, c.role)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !process.env.INSECURE_COOKIE,
    path: '/',
    maxAge: DAYS[c.role] * 86400,
  });
}
export const openOwner = () => save({ role: 'admin' });
export async function openWithKey(key: string) {
  const { rows } = await q<{ id: number; key_v: number }>('SELECT id, key_v FROM accesses WHERE key_hash = $1 AND active', [hashKey(key)]);
  if (!rows[0]) return false;
  await save({ role: 'user', id: rows[0].id, v: rows[0].key_v });
  return true;
}
export async function closeSession() {
  (await cookies()).delete(COOKIE);
}

/** Quién ha entrado. Los accesos se consultan cada vez: si le quitas un permiso, lo pierde al momento. */
export async function getAccess(): Promise<Access | null> {
  const [body, mac] = ((await cookies()).get(COOKIE)?.value ?? '').split('.');
  if (!body || !mac) return null;
  let c: Cookie;
  try {
    c = JSON.parse(Buffer.from(body, 'base64url').toString());
    if ((c.role !== 'admin' && c.role !== 'user') || !same(mac, sign(body, c.role)) || !(c.exp > Date.now())) return null;
  } catch {
    return null;
  }
  if (c.role === 'admin') return { owner: true, id: null, name: 'Organización', perms: [], events: null };
  const { rows } = await q<{ id: number; name: string; perms: Perm[]; events: number[] | null; stale: boolean }>(
    `SELECT id, name, perms, events, COALESCE(last_seen < now() - interval '1 minute', TRUE) AS stale
     FROM accesses WHERE id = $1 AND key_v = $2 AND active`,
    [c.id, c.v],
  );
  const a = rows[0];
  if (!a) return null;
  if (a.stale) await q('UPDATE accesses SET last_seen = now() WHERE id = $1', [a.id]);
  return { owner: false, id: a.id, name: a.name, perms: a.perms, events: a.events };
}
export const sees = (a: Access, eventId: number) => a.events === null || a.events.includes(eventId);
export const toMe = (a: Access): Me => ({ owner: a.owner, name: a.name, perms: a.perms });
/** A dónde va cada uno al entrar. */
export const homeOf = (a: Access) =>
  a.owner ? '/panel' : a.perms.includes('scan') ? '/puerta' : a.perms.includes('view') ? '/panel' : a.perms.includes('promote') ? '/rrpp' : '/puerta';
