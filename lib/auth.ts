import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export type Role = 'admin' | 'door';
export type Session = { role: Role; door: string; exp: number };

const COOKIE = 'sesion';
const HOURS: Record<Role, number> = { admin: 72, door: 18 };

function env(name: string, min = 1) {
  const v = process.env[name] ?? '';
  if (v.length < min) throw new Error(`Falta la variable ${name}${min > 1 ? ` (mínimo ${min} caracteres)` : ''}`);
  return v;
}
const passwordFor = (role: Role) => (role === 'admin' ? env('ADMIN_PASSWORD', 8) : env('DOOR_PIN', 6));

// La clave incluye la contraseña del rol: si la cambias, se cierran sus sesiones.
function sign(body: string, role: Role) {
  return createHmac('sha256', `${env('SESSION_SECRET', 32)}|${passwordFor(role)}`).update(body).digest('base64url');
}
function same(a: string, b: string) {
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

export const checkPassword = (role: Role, password: string) => same(password, passwordFor(role));

export async function openSession(role: Role, door: string) {
  const s: Session = { role, door, exp: Date.now() + HOURS[role] * 3600_000 };
  const body = Buffer.from(JSON.stringify(s)).toString('base64url');
  (await cookies()).set(COOKIE, `${body}.${sign(body, role)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !process.env.INSECURE_COOKIE,
    path: '/',
    maxAge: HOURS[role] * 3600,
  });
}
export async function closeSession() {
  (await cookies()).delete(COOKIE);
}

/** Devuelve la sesión si es válida. El administrador también puede usar la puerta. */
export async function getSession(need: Role): Promise<Session | null> {
  const [body, mac] = ((await cookies()).get(COOKIE)?.value ?? '').split('.');
  if (!body || !mac) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString()) as Session;
    if (s.role !== 'admin' && s.role !== 'door') return null;
    if (!same(mac, sign(body, s.role)) || s.exp < Date.now()) return null;
    return need === 'admin' && s.role !== 'admin' ? null : s;
  } catch {
    return null;
  }
}
