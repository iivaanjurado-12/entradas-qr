import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { route, UserError } from '@/lib/api';
import { sees, type Access } from '@/lib/auth';
import { q, tx, type Attendee } from '@/lib/db';
import type { Item, SavedParty, SavedPerson } from '@/lib/offline';
import { giveBack } from '@/lib/pay';
import { can, maskDni } from '@/lib/perms';
import { isMethod } from '@/lib/types';

const sha = (s: string) => createHash('sha256').update(s).digest('base64url');

/** La lista del día para el móvil de la puerta. No lleva los QR, solo su huella: con ella no se puede hacer una entrada. */
export const GET = route('offline', async (_b, who, req) => {
  const { rows: parties } = await q<SavedParty>(
    `SELECT e.id, e.name, e.color, e.poster IS NOT NULL AS has_poster, e.poster_v,
       to_char(e.starts_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS starts, to_char(e.ends_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI') AS ends,
       (extract(epoch FROM e.starts_at - interval '6 hours') * 1000)::float8 AS opens, (extract(epoch FROM e.ends_at) * 1000)::float8 AS closes,
       COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color, 'drinks', t.drinks, 'kind', t.kind, 'price', t.price)) FROM ticket_types t WHERE t.event_id = e.id), '[]') AS types
     FROM events e WHERE e.ends_at > now() AND e.starts_at < now() + interval '18 hours' AND ($1::int[] IS NULL OR e.id = ANY ($1)) ORDER BY e.starts_at, e.id`,
    [who.events],
  );
  const { rows } = await q<Attendee>('SELECT * FROM attendees WHERE event_id = ANY ($1::int[]) ORDER BY id', [parties.map((p) => p.id)]);
  const people: SavedPerson[] = rows.map((a) => ({
    i: a.id, e: a.event_id, h: sha(a.token), n: a.name, d: can(who, 'dni') ? a.dni : maskDni(a.dni), t: a.type_id,
    s: a.status !== 'approved' ? 2 : a.cancelled ? 1 : 0, u: a.used_at && new Date(a.used_at).toISOString(), w: a.used_door, p: a.paid_at ? 1 : 0,
  }));
  // Si no ha cambiado nada, no se vuelve a mandar.
  const v = sha(JSON.stringify([parties, people]));
  return new URL(req.url).searchParams.get('v') === v ? { v, now: Date.now() } : { v, now: Date.now(), parties, people };
});

const alert = (c: PoolClient, a: { id: number | null; event_id: number; name: string }, kind: string, who: Access, at: Date, scanId: string, other?: Attendee) =>
  c.query(
    `INSERT INTO alerts (event_id, attendee_id, kind, name, door, at, other_door, other_at, scan_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
    [a.event_id, a.id, kind, a.name, who.name, at, other?.used_door ?? null, other?.used_at ?? null, scanId],
  );

/** Apunta una entrada que se dio sin conexión. Devuelve el aviso, si algo no cuadra. */
async function apply(c: PoolClient, x: Item, who: Access): Promise<{ kind: string; name: string; door?: string | null; at?: string | null } | null> {
  if (x.reject) {
    const eventId = await giveBack(c, x.id, x.scanId, who);
    if (eventId) await c.query("INSERT INTO scans (attendee_id, event_id, result, door, access_id) VALUES ($1, $2, 'rejected', $3, $4)", [x.id, eventId, who.name, who.id]);
    return null;
  }
  // La hora del móvil nunca puede quedar en el futuro.
  const at = new Date(Math.min(x.at, Date.now()));
  const a = (await c.query<Attendee>('SELECT * FROM attendees WHERE id = $1 FOR UPDATE', [x.id])).rows[0];
  if (!a) {
    // Se quitó de la fiesta mientras el móvil estaba sin conexión.
    if (!(await c.query('SELECT 1 FROM events WHERE id = $1', [x.eventId])).rowCount) return null;
    await alert(c, { id: null, event_id: x.eventId, name: x.name.slice(0, 120) }, 'gone', who, at, x.scanId);
    return { kind: 'gone', name: x.name };
  }
  let out: Awaited<ReturnType<typeof apply>> = null;
  const log = (result: string) =>
    c.query('INSERT INTO scans (attendee_id, event_id, result, door, access_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [a.id, a.event_id, result, who.name, who.id, at]);
  const enter = () => c.query('UPDATE attendees SET used_at = $2, used_door = $3, used_scan = $4 WHERE id = $1', [a.id, at, who.name, x.scanId]);

  if (x.pay && isMethod(x.pay.method) && can(who, 'charge')) {
    const cents = Number.isInteger(x.pay.cents) && x.pay.cents > 0 && x.pay.cents <= 1_000_000 ? x.pay.cents : 0;
    const done = cents && (await c.query(
      `INSERT INTO payments (event_id, attendee_id, cents, method, by_name, access_id, at, scan_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (scan_id) DO NOTHING`,
      [a.event_id, a.id, cents, x.pay.method, who.name, who.id, at, x.scanId],
    )).rowCount;
    if (done && a.paid_at) {
      await alert(c, a, 'paid', who, at, x.scanId);
      out = { kind: 'paid', name: a.name };
    }
    if (done) await c.query('UPDATE attendees SET paid_at = COALESCE(paid_at, $2) WHERE id = $1', [a.id, at]);
  }
  if (!a.used_at) {
    await enter();
    await log('valid');
  } else if (a.used_scan !== x.scanId) {
    const seen = await c.query("SELECT 1 FROM alerts WHERE scan_id = $1 AND kind = 'double'", [x.scanId]);
    if (seen.rowCount) return out;
    await alert(c, a, 'double', who, at, x.scanId, a);
    await log('double');
    out = { kind: 'double', name: a.name, door: a.used_door, at: a.used_at };
    // Cuenta como entrada la que fue antes.
    if (at < new Date(a.used_at)) await enter();
  }
  if (a.cancelled || a.status !== 'approved') {
    await alert(c, a, 'cancelled', who, at, x.scanId);
    out ??= { kind: 'cancelled', name: a.name };
  } else if (x.h && x.h !== sha(a.token)) {
    await alert(c, a, 'old', who, at, x.scanId);
    out ??= { kind: 'old', name: a.name };
  }
  return out;
}

/** Entradas dadas sin conexión, en orden. Se puede repetir sin miedo: cada una lleva su identificador. */
export const POST = route<{ items: Item[] }>('scan', async (b, who) => {
  if (!Array.isArray(b.items) || b.items.length > 200) throw new UserError('Petición incorrecta');
  const done: string[] = [];
  const problems: NonNullable<Awaited<ReturnType<typeof apply>>>[] = [];
  for (const raw of b.items) {
    const x: Item = { ...raw, id: Number(raw.id), eventId: Number(raw.eventId), at: Number(raw.at), scanId: String(raw.scanId ?? ''), name: String(raw.name ?? '') };
    if (!Number.isInteger(x.id) || !Number.isInteger(x.eventId) || !Number.isFinite(x.at) || x.scanId.length < 16 || x.scanId.length > 64) throw new UserError('Petición incorrecta');
    // La fiesta la dice la base de datos, no el móvil.
    const real = (await q<{ event_id: number }>('SELECT event_id FROM attendees WHERE id = $1', [x.id])).rows[0]?.event_id ?? x.eventId;
    if (!sees(who, real)) continue;
    const p = await tx((c) => apply(c, { ...x, eventId: real }, who));
    if (p) problems.push(p);
    done.push(x.key);
  }
  return { done, problems };
});
