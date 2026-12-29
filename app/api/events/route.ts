import { route, UserError } from '@/lib/api';
import { listParties } from '@/lib/events';
import { q } from '@/lib/db';
import { syncPeople } from '@/lib/registry';

type Body = { id?: number; name?: string; date?: string; from?: string; to?: string; place?: string; message?: string; color?: string; poster?: string | null };
const t = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);

export const GET = route('owner', async () => ({ parties: await listParties() }));

/** Crea una fiesta o, si llega el id, la modifica. poster: imagen nueva, null para quitarla, sin definir para dejarla. */
export const POST = route<Body>('owner', async (b) => {
  const name = t(b.name, 120);
  if (!name) throw new UserError('Ponle un nombre a la fiesta');
  if (!/^20\d\d-\d\d-\d\d$/.test(b.date ?? '') || !/^\d\d:\d\d$/.test(b.from ?? '') || !/^\d\d:\d\d$/.test(b.to ?? '')) {
    throw new UserError('Revisa la fecha y las horas');
  }
  const color = /^#[0-9a-f]{6}$/i.test(b.color ?? '') ? b.color! : '#ff5a36';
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
  } else if (b.mode === 'delete') {
    await syncPeople(id);
    // Guardar la asistencia y borrar la fiesta va en una sola operación: o las dos cosas o ninguna.
    await q(
      `WITH saved AS (
         INSERT INTO history (person_id, party, starts_at, entered_at)
         SELECT a.person_id, e.name, e.starts_at, a.used_at FROM attendees a JOIN events e ON e.id = a.event_id
         WHERE e.id = $1 AND a.person_id IS NOT NULL AND (NOT a.cancelled OR a.used_at IS NOT NULL)
       )
       DELETE FROM events WHERE id = $1`,
      [id],
    );
  } else throw new UserError('Acción desconocida');
});
