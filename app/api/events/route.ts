import { route, UserError } from '@/lib/api';
import { listParties } from '@/lib/events';
import { q } from '@/lib/db';
import { syncPeople } from '@/lib/registry';
import { partyStats } from '@/lib/stats';
import { plain, TYPE_COLORS } from '@/lib/types';

type Body = { id?: number; name?: string; date?: string; from?: string; to?: string; place?: string; message?: string; color?: string; poster?: string | null; types?: TypeBody[]; signup?: boolean };
type TypeBody = { id?: number | null; name?: string; color?: string; drinks?: number; kind?: string; price?: number | null };
const t = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);

function readTypes(list: TypeBody[]) {
  if (!list.length) throw new UserError('Deja al menos un tipo de entrada');
  if (list.length > 20) throw new UserError('Máximo 20 tipos de entrada');
  const types = list.map((x, pos) => ({
    id: Number.isInteger(x.id) ? x.id! : null,
    name: t(x.name, 40),
    color: /^#[0-9a-f]{6}$/i.test(x.color ?? '') ? x.color! : TYPE_COLORS[pos % TYPE_COLORS.length],
    drinks: Number(x.drinks) || 0,
    kind: x.kind === 'paid' ? 'paid' : 'invite',
    price: x.kind === 'paid' && x.price ? Number(x.price) : null,
    pos,
  }));
  if (types.some((x) => !x.name)) throw new UserError('Ponle nombre a todos los tipos de entrada');
  if (new Set(types.map((x) => plain(x.name))).size < types.length) throw new UserError('Hay dos tipos de entrada con el mismo nombre');
  if (types.some((x) => !Number.isInteger(x.drinks) || x.drinks < 0 || x.drinks > 20)) throw new UserError('Las consumiciones van de 0 a 20');
  if (types.some((x) => x.price !== null && (!Number.isInteger(x.price) || x.price < 0 || x.price > 1_000_000))) throw new UserError('Revisa los precios');
  return types;
}

/** Guarda los tipos de una fiesta de una vez: cambia los que siguen, crea los nuevos y quita los demás. */
async function saveTypes(eventId: number, types: ReturnType<typeof readTypes>) {
  try {
    await q(
      `WITH x AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(id int, name text, color text, drinks int, kind text, price int, pos int)),
         gone AS (DELETE FROM ticket_types WHERE event_id = $1 AND id <> ALL ($3::int[])),
         kept AS (UPDATE ticket_types k SET name = x.name, color = x.color, drinks = x.drinks, kind = x.kind, price = x.price, pos = x.pos
                  FROM x WHERE k.id = x.id AND k.event_id = $1)
       INSERT INTO ticket_types (event_id, name, color, drinks, kind, price, pos)
       SELECT $1::int, name, color, drinks, kind, price, pos FROM x WHERE id IS NULL ORDER BY pos`,
      [eventId, JSON.stringify(types), types.flatMap((x) => (x.id === null ? [] : [x.id]))],
    );
  } catch (e) {
    if ((e as { code?: string }).code === '23503') throw new UserError('No puedes quitar un tipo de entrada que tiene gente, aunque esté por aprobar. Cámbiala antes de tipo.');
    throw e;
  }
}

export const GET = route('owner', async () => ({ parties: await listParties() }));

/** Crea una fiesta o, si llega el id, la modifica. poster: imagen nueva, null para quitarla, sin definir para dejarla. */
export const POST = route<Body>('owner', async (b) => {
  const name = t(b.name, 120);
  if (!name) throw new UserError('Ponle un nombre a la fiesta');
  if (!/^20\d\d-\d\d-\d\d$/.test(b.date ?? '') || !/^\d\d:\d\d$/.test(b.from ?? '') || !/^\d\d:\d\d$/.test(b.to ?? '')) {
    throw new UserError('Revisa la fecha y las horas');
  }
  const color = /^#[0-9a-f]{6}$/i.test(b.color ?? '') ? b.color! : '#ff5a36';
  const types = b.types ? readTypes(b.types) : b.id ? null : readTypes([{ name: 'General' }]);
  let poster: Buffer | null = null;
  if (b.poster) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b.poster);
    poster = m ? Buffer.from(m[1], 'base64') : null;
    if (!poster || poster[0] !== 0xff || poster[1] !== 0xd8) throw new UserError('El cartel no es una imagen válida');
    if (poster.length > 1_500_000) throw new UserError('El cartel pesa demasiado');
  }
  // Si la hora de fin es menor que la de inicio, la fiesta acaba al día siguiente.
  const start = `($2::date + $3::time)`;
  const end = `($2::date + $4::time + CASE WHEN $4::time <= $3::time THEN interval '1 day' ELSE interval '0' END)`;
  const values = [name, b.date, b.from, b.to, t(b.place, 160), t(b.message, 1500), color];
  if (b.id && types) await saveTypes(Number(b.id), types);
  const { rows } = b.id
    ? await q<{ id: number }>(
        `UPDATE events SET name = $1, starts_at = ${start} AT TIME ZONE 'Europe/Madrid', ends_at = ${end} AT TIME ZONE 'Europe/Madrid',
           place = $5, message = $6, color = $7 WHERE id = $8 RETURNING id`,
        [...values, Number(b.id)],
      )
    : await q<{ id: number }>(
        `INSERT INTO events (name, starts_at, ends_at, place, message, color)
         VALUES ($1, ${start} AT TIME ZONE 'Europe/Madrid', ${end} AT TIME ZONE 'Europe/Madrid', $5, $6, $7) RETURNING id`,
        values,
      );
  if (!rows[0]) throw new UserError('Esa fiesta ya no existe', 404);
  if (!b.id) await saveTypes(rows[0].id, types!);
  if (typeof b.signup === 'boolean') await q('UPDATE events SET signup = $2 WHERE id = $1', [rows[0].id, b.signup]);
  if (b.poster !== undefined) await q('UPDATE events SET poster = $2, poster_v = poster_v + 1 WHERE id = $1', [rows[0].id, poster]);
  return { id: rows[0].id };
});

/** reset: deja las entradas de la fiesta sin usar. delete: borra la fiesta, pero su gente y su asistencia quedan en el registro. */
export const DELETE = route<{ id: number; mode: string; confirm: string }>('owner', async (b) => {
  if (b.confirm !== 'BORRAR') throw new UserError('Escribe BORRAR para confirmar');
  const id = Number(b.id);
  if (b.mode === 'reset') {
    await q('UPDATE attendees SET used_at = NULL, used_door = NULL, used_scan = NULL WHERE event_id = $1', [id]);
    await q('DELETE FROM scans WHERE event_id = $1', [id]);
    await q('DELETE FROM alerts WHERE event_id = $1', [id]);
  } else if (b.mode === 'delete') {
    await syncPeople(id);
    const stats = await partyStats(id);
    if (!stats) return;
    // Guardar el resumen, la asistencia y borrar la fiesta va en una sola operación: o todo o nada.
    await q(
      `WITH summary AS (
         INSERT INTO summaries (name, starts_at, data) SELECT name, starts_at, $2::jsonb FROM events WHERE id = $1 RETURNING id
       ), saved AS (
         INSERT INTO history (person_id, party, starts_at, entered_at, type, reviewed_by, summary_id)
         SELECT a.person_id, e.name, e.starts_at, a.used_at, t.name, a.reviewed_by, (SELECT id FROM summary) FROM attendees a JOIN events e ON e.id = a.event_id LEFT JOIN ticket_types t ON t.id = a.type_id
         WHERE e.id = $1 AND a.person_id IS NOT NULL AND (NOT a.cancelled OR a.used_at IS NOT NULL)
       )
       DELETE FROM events WHERE id = $1`,
      [id, JSON.stringify(stats)],
    );
  } else throw new UserError('Acción desconocida');
});
